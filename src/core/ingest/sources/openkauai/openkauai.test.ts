import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { readExtract } from "../../extract-file";
import type { HttpFetch } from "../../http";
import { fileRawStore } from "../../raw-store";
import { runFetch } from "../../run";
import type { RunEnv } from "../../run";
import { MemoryDb } from "../../testing/memory-db";
import { canonicalJson, decodeCallback } from "./fetch";
import { openkauaiSource } from "./index";
import { parseSnapshots, snapshotByWeek, weekEnding } from "./parse";
import type { SearchPayload } from "./parse";

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ingest-openkauai-"));
  process.env.DATA_DIR = root;
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const listing = (
  id: string,
  status: string,
  category: string,
  area: string,
) => ({ id, name: `Business ${id}`, status, category, area, town: "" });

const search = (listings: Array<ReturnType<typeof listing>>) => ({
  generatedAt: "2026-12-15T12:12:37-10:00",
  options: {
    statuses: ["Open", "Open — Limited"],
    categories: ["Dining & Food", "Golf Course"],
    areas: ["Līhuʻe", "North Shore"],
  },
  listings,
});

const LISTINGS = [
  listing("OK-1", "Open", "Dining & Food", "Līhuʻe"),
  listing("OK-2", "Open — Limited", "Dining & Food", ""),
  listing("OK-3", "Open", "Retail & Shopping", "North Shore"),
];

/** An Apps Script callback body, keys in reverse order. */
function envelope(payload: Record<string, unknown>): string {
  const reversed = Object.fromEntries(Object.entries(payload).reverse());
  return `)]}'\n\n${JSON.stringify([
    ["op.exec", [0, JSON.stringify(reversed)]],
    ["di", 42],
  ])}\n`;
}

type Site = {
  search: Record<string, unknown> | string | null;
  map: Record<string, unknown> | null;
};

function fakeSite(site: Site, requests: string[]): HttpFetch {
  return async (url, init) => {
    const app = url.includes("/s/SEARCH/") ? "search" : "map";
    const call = JSON.parse(
      new URLSearchParams(String(init?.body)).get("request")!,
    ) as unknown[];
    requests.push(`${init?.method} ${app} ${String(call[0])}`);
    const body = site[app];
    if (body === null) return new Response("gone", { status: 404 });
    return new Response(typeof body === "string" ? body : envelope(body));
  };
}

function setup(site: Site) {
  const db = new MemoryDb();
  const requests: string[] = [];
  const dl = db.addDownloader({
    handle: "openkauai",
    source_key: "openkauai",
    strategy: "custom",
    config: { searchDeploymentId: "SEARCH", mapDeploymentId: "MAP" },
  });
  db.addExtractor(
    { handle: "openkauai", source_key: "openkauai", config: {} },
    [{ downloaderId: dl.id }],
  );
  const env: Partial<RunEnv> = {
    db,
    store: fileRawStore(root),
    http: fakeSite(site, requests),
    sources: { openkauai: openkauaiSource },
    sleep: async () => {},
  };
  return { db, env, requests };
}

const snap = (
  listings: Array<ReturnType<typeof listing>>,
  firstPulled: string,
  lastPulled = firstPulled,
) => ({ payload: search(listings) as SearchPayload, firstPulled, lastPulled });

const value = (
  rows: ReturnType<typeof parseSnapshots>["rows"],
  date: string,
  status: string,
  category: string,
  area: string,
) =>
  rows.find(
    (r) =>
      r.date === date &&
      r.dims.status === status &&
      r.dims.category === category &&
      r.dims.area === area,
  )?.value;

describe("openkauai fetch helpers", () => {
  test("decodeCallback reads the op.exec payload", () => {
    expect(decodeCallback(envelope({ a: 1, b: "ʻ" }))).toEqual({
      a: 1,
      b: "ʻ",
    });
    expect(() => decodeCallback(')]}\'\n\n[["di",1]]')).toThrow(
      "no op.exec payload",
    );
  });

  test("canonicalJson sorts keys, keeps array order", () => {
    expect(canonicalJson({ b: [{ d: 1, c: 2 }, 3], a: null })).toBe(
      '{"a":null,"b":[{"c":2,"d":1},3]}',
    );
  });
});

describe("openkauai parse", () => {
  test("weekEnding is the Saturday of a Sunday–Saturday week", () => {
    expect(weekEnding("2026-12-13")).toBe("2026-12-19"); // Sunday
    expect(weekEnding("2026-12-15")).toBe("2026-12-19");
    expect(weekEnding("2026-12-19")).toBe("2026-12-19"); // Saturday
    expect(weekEnding("2026-12-20")).toBe("2026-12-26");
  });

  test("a week takes the latest snapshot pulled in it", () => {
    const a = snap(LISTINGS, "2026-12-05", "2026-12-19"); // seen 3 Saturdays
    const b = snap(LISTINGS.slice(0, 1), "2026-12-12"); // differed once
    const c = snap(LISTINGS.slice(0, 2), "2027-01-02"); // after a missed week
    const weeks = snapshotByWeek([c, a, b]);
    expect([...weeks.keys()].sort()).toEqual([
      "2026-12-05",
      "2026-12-12",
      "2026-12-19",
      "2027-01-02",
    ]);
    expect(weeks.get("2026-12-05")).toBe(a);
    expect(weeks.get("2026-12-12")).toBe(b);
    expect(weeks.get("2026-12-19")).toBe(a);
    expect(parseSnapshots([a, b, c]).stats).toMatchObject({
      weeks: 4,
      weeksWithoutPull: 1,
      latestWeek: "2027-01-02",
      listings: 2,
    });
  });

  test("counts every combination with totals and zeros", () => {
    const { rows, checks } = parseSnapshots([snap(LISTINGS, "2026-12-19")]);
    expect(checks.every((c) => c.passed)).toBe(true);
    const v = (s: string, c: string, a: string) =>
      value(rows, "2026-12-19", s, c, a);
    expect(v("All", "All", "All")).toBe(3);
    expect(v("Open", "All", "All")).toBe(2);
    expect(v("Open - Limited", "Dining & Food", "(none)")).toBe(1);
    expect(v("All", "Dining & Food", "All")).toBe(2);
    expect(v("Open", "All", "Līhu'e")).toBe(1);
    // a category only a listing carries, an option nobody uses, a status at 0
    expect(v("Open", "Retail & Shopping", "North Shore")).toBe(1);
    expect(v("All", "Golf Course", "All")).toBe(0);
    expect(v("Temporarily Closed", "All", "All")).toBe(0);
    // 6 statuses x 4 categories x 4 areas, each including All
    expect(rows.length).toBe(6 * 4 * 4);
  });

  test("an unknown status or a repeated id fails the run", () => {
    const { checks } = parseSnapshots([
      snap(
        [
          listing("OK-1", "Open", "Other", ""),
          listing("OK-1", "Permanently Closed", "Other", ""),
        ],
        "2026-12-19",
      ),
    ]);
    const failed = checks.filter((c) => !c.passed).map((c) => c.check);
    expect(failed).toEqual(["openkauai:statuses", "openkauai:ids"]);
    expect(
      checks.find((c) => c.check === "openkauai:statuses")!.details,
    ).toEqual(["2026-12-19: Permanently Closed"]);
  });
});

describe("openkauai source", () => {
  test("stores both datasets; an unchanged site is no new vintage", async () => {
    const site: Site = {
      search: search(LISTINGS),
      map: {
        generatedAt: "Dec 15, 2026 12:12 PM",
        businesses: [{ id: "OK-1", latitude: 22.2, longitude: -159.5 }],
        unmapped: [],
      },
    };
    const { db, env, requests } = setup(site);

    const first = await runFetch("openkauai", { env });
    expect(first.status).toBe("ok");
    expect(requests).toEqual([
      "POST search getBootstrapData",
      "POST map getMapData",
    ]);
    expect(db.artifacts.map((a) => a.artifact_key).sort()).toEqual([
      "map",
      "search",
    ]);
    const stored = db.artifacts.find((a) => a.artifact_key === "search")!;
    const body = readFileSync(join(root, stored.storage_path), "utf8");
    expect(body).not.toContain("generatedAt");
    expect(body).toContain("Līhuʻe"); // stored as the site spells it

    // MemoryDb's clock is Wednesday 2026-10-14: the week ending 10-17
    const out = readExtract(
      join(root, db.extractionRun(first.extractions[0].runId!).outputPath!),
    );
    expect(out.dims).toEqual(["status", "category", "area"]);
    expect(new Set(out.rows.map((r) => r.date))).toEqual(
      new Set(["2026-10-17"]),
    );
    expect(value(out.rows, "2026-10-17", "Open", "All", "All")).toBe(2);
    expect(value(out.rows, "2026-10-17", "All", "All", "Līhu'e")).toBe(1);

    // same listings, new timestamp (and the fake reorders keys)
    (site.search as Record<string, unknown>).generatedAt = "later";
    const second = await runFetch("openkauai", { env });
    expect(second.status).toBe("unchanged");
    expect(db.artifacts.length).toBe(2);

    // a listing reopens
    site.search = search([
      ...LISTINGS.slice(0, 1),
      listing("OK-2", "Open", "Dining & Food", ""),
      ...LISTINGS.slice(2),
    ]);
    const third = await runFetch("openkauai", { env });
    expect(third.status).toBe("ok");
    const out3 = readExtract(
      join(root, db.extractionRun(third.extractions[0].runId!).outputPath!),
    );
    expect(value(out3.rows, "2026-10-17", "Open", "All", "All")).toBe(3);
  });

  test("a bad search response fails the run and stores nothing", async () => {
    for (const bad of [
      null, // 404: deployment id changed
      envelope({ listings: [] }),
      envelope({ listings: [{ id: "OK-1", name: "No status" }] }),
      ')]}\'\n\n[["di",1]]',
    ]) {
      const { db, env, requests } = setup({ search: bad, map: null });
      const run = await runFetch("openkauai", { env });
      expect(run.status).toBe("failed");
      expect(run.message).toContain("getBootstrapData");
      expect(db.artifacts.length).toBe(0);
      expect(run.extractions).toEqual([]);
      expect(requests).toEqual(["POST search getBootstrapData"]);
    }
  });

  test("a failed map is a warning: the listings are still extracted", async () => {
    const { db, env } = setup({ search: search(LISTINGS), map: null });
    const run = await runFetch("openkauai", { env });
    expect(run.status).toBe("ok");
    expect(db.artifacts.map((a) => a.artifact_key)).toEqual(["search"]);
    expect((run.stats.warnings as string[])[0]).toContain("map (getMapData)");
    expect(run.extractions[0].status).toBe("ok");
  });
});
