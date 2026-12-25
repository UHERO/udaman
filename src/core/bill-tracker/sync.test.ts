import { describe, expect, test } from "bun:test";

import type { BillRow } from "./bill-collection";
import {
  numberedEntries,
  type LegiscanMasterEntry,
  type LegiscanSearchHit,
} from "./legiscan";
import {
  buildDigest,
  fillMissingStatuses,
  planSync,
  SMS_MAX,
  STATUS_LOOKUP_MAX,
} from "./sync";
import type { BillChange } from "./types";

function hit(
  id: number,
  hash: string,
  extra: Partial<LegiscanSearchHit> = {},
): LegiscanSearchHit {
  return {
    relevance: 90,
    state: "HI",
    bill_number: `HB${id}`,
    bill_id: id,
    change_hash: hash,
    url: `https://legiscan.com/HI/bill/HB${id}/2027`,
    text_url: `https://legiscan.com/HI/text/HB${id}/2027`,
    research_url: `https://capitol.hawaii.gov/HB${id}`,
    last_action_date: "2027-01-22",
    last_action: "Introduced.",
    title: `Relating to item ${id}`,
    ...extra,
  };
}

function master(
  id: number,
  hash: string,
  status: number,
  extra: Partial<LegiscanMasterEntry> = {},
): LegiscanMasterEntry {
  return {
    bill_id: id,
    number: `HB${id}`,
    change_hash: hash,
    url: `https://legiscan.com/HI/bill/HB${id}/2027`,
    status_date: null,
    status,
    last_action_date: "2027-01-22",
    last_action: "Introduced.",
    title: `Relating to item ${id}`,
    description: null,
    ...extra,
  };
}

function row(id: number, hash: string, extra: Partial<BillRow> = {}): BillRow {
  return {
    bill_id: id,
    bill_number: `HB${id}`,
    change_hash: hash,
    title: `Relating to item ${id}`,
    status: "Introduced",
    last_action: "Introduced.",
    last_action_date: "2027-01-22",
    relevance: 90,
    state: "HI",
    url: `https://legiscan.com/HI/bill/HB${id}/2027`,
    text_url: `https://legiscan.com/HI/text/HB${id}/2027`,
    research_url: `https://capitol.hawaii.gov/HB${id}`,
    source: "search",
    added_by: null,
    created_at: "2027-01-22 07:30:00",
    updated_at: null,
    ...extra,
  };
}

describe("numberedEntries", () => {
  test("keeps the numbered entries in order, wherever the metadata key is", () => {
    expect(
      numberedEntries({ summary: { count: 2 }, "1": "b", "0": "a", "10": "c" }),
    ).toEqual(["a", "b", "c"]);
  });
});

describe("planSync", () => {
  test("adds new hits with their master-list status", () => {
    const plan = planSync([hit(1, "a")], new Map([[1, master(1, "a", 1)]]), []);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0].status).toBe("Introduced");
    expect(plan.added.map((c) => c.billNumber)).toEqual(["HB1"]);
    expect(plan.updates).toHaveLength(0);
  });

  test("at a session rollover (empty master list), stored statuses survive", () => {
    // LegiScan opens the new session's master list while search still
    // returns the old session's bills (seen 2026-12-24 for 2027).
    const plan = planSync(
      [hit(1, "a"), hit(2, "b2", { last_action: "Carried over." })],
      new Map(),
      [row(2, "b1", { status: "Engrossed" })],
    );
    expect(plan.inserts.map((b) => b.status)).toEqual([null]);
    expect(plan.updates[0].status).toBe("Engrossed");
    expect(plan.updated[0].changed).toEqual(["last_action"]);
  });

  test("new bills without a master-list status are looked up, capped", async () => {
    const plan = planSync([hit(1, "a"), hit(2, "b")], new Map(), []);
    const asked: number[] = [];
    const looked = await fillMissingStatuses(plan, async (id) => {
      asked.push(id);
      if (id === 2) throw new Error("LegiScan down");
      return 3;
    });
    expect(looked).toBe(2);
    expect(asked).toEqual([1, 2]);
    expect(plan.inserts.map((b) => b.status)).toEqual(["Enrolled", null]);
    expect(plan.added.map((c) => c.status)).toEqual(["Enrolled", null]);

    const many = planSync(
      Array.from({ length: STATUS_LOOKUP_MAX + 5 }, (_, i) => hit(i + 1, "h")),
      new Map(),
      [],
    );
    expect(await fillMissingStatuses(many, async () => 1)).toBe(
      STATUS_LOOKUP_MAX,
    );
  });

  test("updates only when the change hash moved, naming the changed fields", () => {
    const plan = planSync(
      [
        hit(1, "same"),
        hit(2, "new", {
          last_action: "Passed Second Reading.",
          last_action_date: "2027-02-10",
        }),
      ],
      new Map([
        [1, master(1, "same", 1)],
        [2, master(2, "new", 2)],
      ]),
      [row(1, "same"), row(2, "old")],
    );
    expect(plan.inserts).toHaveLength(0);
    expect(plan.updated).toHaveLength(1);
    expect(plan.updated[0].billNumber).toBe("HB2");
    expect(plan.updated[0].changed.sort()).toEqual(
      ["last_action", "last_action_date", "status"].sort(),
    );
  });

  test("refreshes tracked bills the search no longer returns, from the master list", () => {
    const plan = planSync(
      [],
      new Map([
        [7, master(7, "h2", 4, { last_action: "Act 12" })],
        [8, master(8, "h8", 1)],
      ]),
      [
        row(7, "h1", { source: "manual", relevance: 55 }),
        row(8, "h8"),
        row(9, "h9"), // prior session, not in this master list
      ],
    );
    expect(plan.updates.map((b) => b.billId)).toEqual([7]);
    expect(plan.updates[0]).toMatchObject({
      status: "Passed",
      lastAction: "Act 12",
      relevance: 55,
      textUrl: "https://legiscan.com/HI/text/HB7/2027",
    });
  });

  test("duplicate hits are planned once", () => {
    const plan = planSync([hit(1, "a"), hit(1, "a")], new Map(), []);
    expect(plan.inserts).toHaveLength(1);
  });
});

describe("buildDigest", () => {
  const change = (n: number, title = `Relating to item ${n}`): BillChange => ({
    billId: n,
    billNumber: `SB${n}`,
    title,
    status: "Introduced",
    url: `https://legiscan.com/HI/bill/SB${n}/2027`,
    changed: [],
  });

  test("nothing to say, nothing sent", () => {
    expect(buildDigest([], [], "2027-01-22")).toEqual([]);
  });

  test("one short message with updates, then new bills, then the page link", () => {
    const [msg, ...rest] = buildDigest(
      [change(2)],
      [change(1)],
      "2027-01-22",
      "https://x/bill-tracker",
    );
    expect(rest).toEqual([]);
    expect(msg).toBe(
      [
        "UHERO Bill Tracker, 2027-01-22",
        "Updated (1):",
        "Relating to item 1 (SB1, Introduced): https://legiscan.com/HI/bill/SB1/2027",
        "New (1):",
        "Relating to item 2 (SB2, Introduced): https://legiscan.com/HI/bill/SB2/2027",
        "https://x/bill-tracker",
      ].join("\n\n"),
    );
  });

  test("a busy day splits into numbered texts Twilio will accept", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      change(i + 1, "x".repeat(300)),
    );
    const msgs = buildDigest(many, [], "2027-03-11");
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(m.length).toBeLessThanOrEqual(SMS_MAX + 10);
    expect(msgs[0].startsWith(`(1/${msgs.length}) `)).toBe(true);
    // Every bill made it into some message
    for (let i = 1; i <= 40; i++) {
      expect(msgs.some((m) => m.includes(`(SB${i},`))).toBe(true);
    }
  });
});
