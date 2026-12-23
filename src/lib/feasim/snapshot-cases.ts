/**
 * API snapshots: a small set of requests whose full responses are saved in
 * __snapshots__/api-responses.json, stamped with the feasim version they were
 * taken at.
 *
 * - After a feasim bump (the stamp differs from the installed version), the
 *   snapshot test refreshes them itself and prints what changed: review that
 *   and the file's git diff, and commit it with the bump.
 * - Otherwise the test fails when any response changes, since that's the
 *   API's own code changing. The failure lists what changed, field by
 *   field; after reviewing an intended change: `bun run snapshot:feasim`.
 *
 * Responses leave out `model` (the feasim version), so an upgrade only shows
 * up where it changes something. Used by snapshots.test.ts and
 * scripts/update-feasim-snapshots.ts; callers stub the API-key lookup
 * (setApiKeyLookup) first.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { NextRequest } from "next/server";

import { GET as calcPathway } from "@/app/api/feasim/calculator/[pathway]/route";
import { GET as calcCompare } from "@/app/api/feasim/calculator/compare/route";
import { GET as defaults } from "@/app/api/feasim/defaults/route";
import { GET as gaugePathway } from "@/app/api/feasim/gauge/[pathway]/route";
import { GET as gaugeCompare } from "@/app/api/feasim/gauge/compare/route";

import { EXAMPLES } from "./docs-content";
import { FEASIM_VERSION, PROGRAMS } from "./params";

export const SNAPSHOT_FILE = join(
  import.meta.dir,
  "__snapshots__/api-responses.json",
);

export interface SnapshotCase {
  name: string;
  path: string;
  query: string;
  /** send an API key (default true) */
  key?: boolean;
}

/** Results trimmed to a few headline fields, so each snapshot stays short. */
const FIELDS = "max_units,affordable_units,dev_cost,dev_roc,rlv_sqft";
const LOT = "lot_sqft=20000&zone_class=BMX-3&height=150";

export const SNAPSHOT_CASES: SnapshotCase[] = [
  ...(["gauge", "calculator"] as const).flatMap((mode) =>
    PROGRAMS.map((p) => ({
      name: `${mode}/${p}`,
      path: `/${mode}/${p}`,
      query: `${EXAMPLES[`/${mode}/${p}`]}&fields=${FIELDS}`,
    })),
  ),
  ...["/gauge/compare", "/calculator/compare"].map((path) => ({
    name: path.slice(1),
    path,
    query: EXAMPLES[path],
  })),
  { name: "defaults (bill7)", path: "/defaults", query: "program=bill7" },
  {
    name: "error: invalid parameters",
    path: "/gauge/bill6",
    query:
      "lot_sqft=20000&zone_class=bmx3&grant_type=pre_construct&land_cots=200&permanent_rate=0",
  },
  {
    name: "error: unknown station area",
    path: "/calculator/tod",
    query: "lot_sqft=40000&zone_class=AMX-2&height=60&station_area=Nowhere",
  },
  { name: "error: unknown pathway", path: "/gauge/bill9", query: LOT },
  { name: "error: no API key", path: "/gauge/bill6", query: LOT, key: false },
];

/** Call the route handler serving `path`, as Next.js would. */
async function requestApi(path: string, query: string, key: boolean) {
  const req = new NextRequest(
    `${process.env.AUTH_URL}/api/feasim${path}?${query}`,
    key ? { headers: { authorization: "Bearer snapshot" } } : undefined,
  );
  const [, mode, last] = path.split("/");
  const res =
    path === "/defaults"
      ? await defaults(req)
      : last === "compare"
        ? await (mode === "gauge" ? gaugeCompare : calcCompare)(req)
        : await (mode === "gauge" ? gaugePathway : calcPathway)(req, {
            params: Promise.resolve({ pathway: last }),
          });
  return { status: res.status, body: await res.json() };
}

export type Snapshot = { request: string; status: number; body: unknown };

/** The response to a case, as saved: status and body, without `model`. */
export async function takeSnapshot(c: SnapshotCase): Promise<Snapshot> {
  const { status, body } = await requestApi(c.path, c.query, c.key ?? true);
  const { model: _model, ...rest } = body as Record<string, unknown>;
  return { request: `${c.path}?${c.query}`, status, body: rest };
}

/**
 * Saved snapshots by case name, and the feasim version they were taken at
 * (none before the first save).
 */
export function loadSnapshots(): {
  version: string | undefined;
  snapshots: Record<string, Snapshot>;
} {
  if (!existsSync(SNAPSHOT_FILE)) return { version: undefined, snapshots: {} };
  const {
    _about: _a,
    _feasim_version: version,
    ...snapshots
  } = JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8"));
  return { version, snapshots };
}

function saveSnapshots(snapshots: Record<string, Snapshot>) {
  const about =
    "Saved feasim API responses; see src/lib/feasim/snapshot-cases.ts. Refreshed by the snapshot test after a feasim bump, or by `bun run snapshot:feasim` — don't edit by hand.";
  mkdirSync(dirname(SNAPSHOT_FILE), { recursive: true });
  writeFileSync(
    SNAPSHOT_FILE,
    `${JSON.stringify({ _about: about, _feasim_version: FEASIM_VERSION, ...snapshots }, null, 2)}\n`,
  );
}

/** A value short enough for one line of the summary. */
const short = (v: unknown) => {
  const s = v === undefined ? "(none)" : JSON.stringify(v);
  return s.length > 40 ? `${s.slice(0, 37)}…` : s;
};

/** How far a number moved: "+3", "−0.004 (−6.2%)". Empty for non-numbers. */
function delta(saved: unknown, current: unknown) {
  if (typeof saved !== "number" || typeof current !== "number") return "";
  const sign = (v: number) => (v < 0 ? "−" : "+");
  const d = current - saved;
  const abs = `${sign(d)}${Number(Math.abs(d).toPrecision(4))}`;
  if (!saved) return abs;
  const pct = (d / Math.abs(saved)) * 100;
  return `${abs} (${sign(pct)}${Number(Math.abs(pct).toFixed(1))}%)`;
}

/** Changed fields listed per snapshot; the rest are counted. */
const SHOWN = 8;

/**
 * Take every snapshot, save them stamped with the installed feasim version,
 * and describe what changed from the saved ones: which responses, which
 * fields, by how much, and why (a feasim bump or the API's own code).
 * Callers stub the API-key lookup first.
 */
export async function refreshSnapshots(): Promise<string> {
  const { version, snapshots: saved } = loadSnapshots();
  const next: Record<string, Snapshot> = {};
  const changed: string[] = [];
  const added: string[] = [];
  const blocks: string[] = [];

  for (const c of SNAPSHOT_CASES) {
    next[c.name] = await takeSnapshot(c);
    const request = `GET ${next[c.name].request}`;
    if (!saved[c.name]) {
      added.push(c.name);
      blocks.push(`+ ${c.name}  (new)\n    ${request}`);
      continue;
    }
    const changes = diffJson(saved[c.name], next[c.name]);
    if (!changes.length) continue;
    changed.push(c.name);
    const fields = changes.map((ch) => ({
      ...ch,
      path: ch.path.replace(/^body\./, ""),
    }));
    const width = Math.max(...fields.slice(0, SHOWN).map((f) => f.path.length));
    const rows = fields
      .slice(0, SHOWN)
      .map((f) =>
        `    ${f.path.padEnd(width)}  ${short(f.saved)} → ${short(f.current)}  ${delta(f.saved, f.current)}`.trimEnd(),
      );
    if (fields.length > SHOWN)
      rows.push(`    … and ${fields.length - SHOWN} more fields`);
    blocks.push(
      `~ ${c.name}  (${fields.length} field${fields.length === 1 ? "" : "s"})\n    ${request}\n${rows.join("\n")}`,
    );
  }
  const removed = Object.keys(saved).filter((name) => !next[name]);
  for (const name of removed) blocks.push(`- ${name}  (no longer a case)`);

  saveSnapshots(next);

  const file = relative(process.cwd(), SNAPSHOT_FILE);
  const bumped = version !== FEASIM_VERSION;
  const unchanged = SNAPSHOT_CASES.length - changed.length - added.length;
  const header = [
    `API snapshots, feasim ${FEASIM_VERSION}${bumped ? ` (were taken at ${version ?? "no version"})` : ""}`,
    file,
    "",
    `${SNAPSHOT_CASES.length} responses: ${changed.length} changed, ${added.length} new, ${removed.length} removed, ${unchanged} unchanged`,
  ];
  if (!blocks.length)
    return [
      ...header,
      bumped
        ? `\nNo response changed with feasim ${FEASIM_VERSION}; the file is restamped. Commit it with the bump.`
        : "\nEvery response matches the saved snapshots; nothing to commit.",
    ].join("\n");

  const why = bumped
    ? `These come with feasim ${version ?? "(none)"} → ${FEASIM_VERSION}: check they're changes the model meant to make.`
    : "feasim hasn't changed, so these come from the API's own code: check each is intended.";
  return [
    ...header,
    "",
    ...blocks.flatMap((b) => [b, ""]),
    why,
    `Saved. Review with \`git diff ${file}\` and commit it with the change that caused it.`,
  ].join("\n");
}

export type Change = { path: string; saved: unknown; current: unknown };

/** Every leaf that differs, as a path like `body.result.max_units`. */
export function diffJson(
  saved: unknown,
  current: unknown,
  path = "",
): Change[] {
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null;
  if (
    isObj(saved) &&
    isObj(current) &&
    Array.isArray(saved) === Array.isArray(current)
  ) {
    const keys = [...new Set([...Object.keys(saved), ...Object.keys(current)])];
    return keys.flatMap((k) =>
      diffJson(
        saved[k],
        current[k],
        Array.isArray(saved) ? `${path}[${k}]` : path ? `${path}.${k}` : k,
      ),
    );
  }
  return JSON.stringify(saved) === JSON.stringify(current)
    ? []
    : [{ path, saved, current }];
}
