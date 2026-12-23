/**
 * Extract weekly listing counts from every stored vintage of `search`.
 *
 * The site only shows the present, so the history is the pulls: each week
 * (Sunday–Saturday, dated by its ending Saturday like every weekly
 * series) takes the latest snapshot pulled in it. A snapshot seen
 * unchanged over several pulls covers every week from its first pull to
 * its last. A week nobody pulled in has no rows.
 *
 * Per week, one count for every combination of status × category × area,
 * each with an "All" total, zeros included (so a series does not vanish
 * when its count reaches 0). Categories and areas are the site's own
 * option lists plus anything a listing carries; a blank one counts under
 * "(none)". Statuses are fixed below: an unknown one fails the run rather
 * than start a new series.
 */

import { readFileSync } from "node:fs";

import { normalizeLabel } from "../../labels";
import type {
  ExtractRow,
  ParseInput,
  ParseResult,
  ValidationResult,
} from "../../types";

export const ALL = "All";
/** The label of a blank category or area. */
export const NONE = "(none)";

/** The site's statuses, as normalizeLabel prints them ("Open — Limited"). */
export const STATUSES = [
  "Open",
  "Open - Limited",
  "Reopening Soon",
  "Temporarily Closed",
  "Status Unconfirmed",
] as const;

type Listing = Record<string, unknown>;
export type SearchPayload = {
  listings?: Listing[];
  options?: { categories?: unknown; areas?: unknown };
};

/**
 * One stored vintage: the payload and when it was first and last pulled
 * (HST wall-clock, YYYY-MM-DD with or without a time after it).
 */
export type Snapshot = {
  payload: SearchPayload;
  firstPulled: string;
  lastPulled: string;
};

const DAY_MS = 86_400_000;

/** The Saturday ending the Sunday–Saturday week of a YYYY-MM-DD(…) day. */
export function weekEnding(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  return new Date(d.getTime() + (6 - d.getUTCDay()) * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

const addDays = (day: string, n: number) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS)
    .toISOString()
    .slice(0, 10);

const label = (v: unknown) => normalizeLabel(String(v ?? "")) || NONE;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(label).filter((s) => s !== NONE) : [];

/** week (ending Saturday) → the latest snapshot pulled in it. */
export function snapshotByWeek(
  snapshots: readonly Snapshot[],
): Map<string, Snapshot> {
  const out = new Map<string, Snapshot>();
  const ordered = [...snapshots].sort((a, b) =>
    a.firstPulled.localeCompare(b.firstPulled),
  );
  for (const s of ordered) {
    const last = weekEnding(s.lastPulled);
    for (let w = weekEnding(s.firstPulled); w <= last; w = addDays(w, 7)) {
      out.set(w, s); // a later first pull replaces an earlier one
    }
  }
  return out;
}

/** Counts of one snapshot, keyed status / category / area (with totals). */
function countSnapshot(payload: SearchPayload): {
  counts: Map<string, { dims: ExtractRow["dims"]; value: number }>;
  unknownStatuses: string[];
  duplicateIds: string[];
} {
  const listings = payload.listings ?? [];
  const categories = new Set(strings(payload.options?.categories));
  const areas = new Set(strings(payload.options?.areas));
  for (const l of listings) {
    categories.add(label(l.category));
    areas.add(label(l.area));
  }
  areas.add(NONE); // the site leaves area blank on many listings

  const key = (s: string, c: string, a: string) => `${s}\u001f${c}\u001f${a}`;
  const counts = new Map<string, { dims: ExtractRow["dims"]; value: number }>();
  for (const status of [ALL, ...STATUSES]) {
    for (const category of [ALL, ...categories]) {
      for (const area of [ALL, ...areas]) {
        counts.set(key(status, category, area), {
          dims: { status, category, area },
          value: 0,
        });
      }
    }
  }

  const known = new Set<string>(STATUSES);
  const unknownStatuses = new Set<string>();
  const ids = new Set<string>();
  const duplicateIds = new Set<string>();
  for (const l of listings) {
    const id = String(l.id ?? "");
    if (ids.has(id)) duplicateIds.add(id);
    ids.add(id);
    const status = label(l.status);
    if (!known.has(status)) {
      unknownStatuses.add(status);
      continue;
    }
    const category = label(l.category);
    const area = label(l.area);
    for (const s of [ALL, status]) {
      for (const c of [ALL, category]) {
        for (const a of [ALL, area]) counts.get(key(s, c, a))!.value++;
      }
    }
  }
  return {
    counts,
    unknownStatuses: [...unknownStatuses],
    duplicateIds: [...duplicateIds],
  };
}

const check = (
  name: string,
  failures: string[],
  ok: string,
  fail: string,
): ValidationResult =>
  failures.length
    ? {
        check: name,
        severity: "hard",
        passed: false,
        message: fail,
        details: failures.slice(0, 20),
      }
    : { check: name, severity: "hard", passed: true, message: ok };

export function parseSnapshots(
  snapshots: readonly Snapshot[],
): ParseResult & { checks: ValidationResult[] } {
  const weeks = [...snapshotByWeek(snapshots)].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const rows: ExtractRow[] = [];
  const unknown: string[] = [];
  const dupes: string[] = [];
  const empty: string[] = [];
  const counted = new Map<Snapshot, ReturnType<typeof countSnapshot>>();
  for (const [week, snapshot] of weeks) {
    let c = counted.get(snapshot);
    if (!c) counted.set(snapshot, (c = countSnapshot(snapshot.payload)));
    if (!snapshot.payload.listings?.length) empty.push(week);
    for (const s of c.unknownStatuses) unknown.push(`${week}: ${s}`);
    for (const id of c.duplicateIds) dupes.push(`${week}: ${id}`);
    for (const { dims, value } of c.counts.values()) {
      rows.push({ dims, date: week, value });
    }
  }

  const first = weeks[0]?.[0];
  const latest = weeks[weeks.length - 1]?.[0];
  const span =
    first && latest
      ? (Date.parse(latest) - Date.parse(first)) / (7 * DAY_MS) + 1
      : 0;
  return {
    rows,
    checks: [
      check(
        "openkauai:listings",
        empty,
        "every pull has listings",
        `${empty.length} week(s) have a pull with no listings`,
      ),
      check(
        "openkauai:statuses",
        unknown,
        `every status is one of ${STATUSES.join(", ")}`,
        "a listing has a status the parser does not know - add it to STATUSES (and bump the version) if the site added or renamed one",
      ),
      check(
        "openkauai:ids",
        dupes,
        "listing ids are unique",
        "a pull has two listings with one id",
      ),
    ],
    stats: {
      weeks: weeks.length,
      weeksWithoutPull: span - weeks.length,
      latestWeek: latest ?? null,
      listings: weeks.length
        ? (weeks[weeks.length - 1][1].payload.listings?.length ?? 0)
        : 0,
    },
  };
}

/**
 * An artifact timestamp as HST wall-clock text. DATETIME columns hold
 * Hawaii wall-clock, which the driver hands back as the UTC fields.
 */
const hstText = (d: Date) => d.toISOString();

export function parseOpenKauai(inputs: readonly ParseInput[]): ParseResult {
  const search = inputs.filter((i) => i.artifact.artifactKey === "search");
  if (search.length === 0) throw new Error("no stored search listings");
  return parseSnapshots(
    search.map((i) => ({
      payload: JSON.parse(readFileSync(i.path, "utf8")) as SearchPayload,
      firstPulled: hstText(i.artifact.fetchedAt),
      lastPulled: hstText(i.artifact.lastSeenAt),
    })),
  );
}
