/**
 * Daily Bill Tracker sync (the `bill-tracker.sync` job; UHU's /api/cron).
 *
 *  1. Search LegiScan's current Hawaii session for DEFAULT_QUERY.
 *  2. Fetch the session master list for status codes and change hashes.
 *  3. Add search hits that aren't tracked yet; update tracked bills whose
 *     change_hash moved — including bills tracked by hand from a custom
 *     search, which the master list covers even when the default query
 *     doesn't find them (UHU never refreshed those).
 *  4. Text the digest to every opted-in subscriber.
 *
 * planSync and buildDigest are pure, for tests.
 */

import { hstToday } from "@catalog/utils/time";

import { Mailer } from "@/core/mailers/mailer";
import { createLogger } from "@/core/observability/logger";
import { OPS_BASE_URL } from "@/core/ops/links";

import BillCollection, {
  SubscriberCollection,
  type BillRow,
  type BillWrite,
} from "./bill-collection";
import { DEFAULT_QUERY, statusLabel } from "./config";
import {
  getBill,
  getMasterList,
  searchBills,
  type LegiscanMasterEntry,
  type LegiscanSearchHit,
} from "./legiscan";
import type { BillChange, SyncSummary } from "./types";

const log = createLogger("bill-tracker.sync");

/** Twilio rejects bodies over 1600 characters; leave room for "(1/3) ". */
export const SMS_MAX = 1500;
const TITLE_MAX = 140;

/**
 * Status for a search hit. The master list only covers LegiScan's current
 * session, and at a session rollover LegiScan opens the new (still empty)
 * master list while search still returns the old session's bills. A bill
 * missing from the master list keeps its stored status rather than being
 * reset to "Pre-filed"; a new one gets null, and runBillSync looks it up.
 */
export function hitToWrite(
  hit: LegiscanSearchHit,
  master: Map<number, LegiscanMasterEntry>,
  row?: BillRow,
): BillWrite {
  const m = master.get(hit.bill_id);
  return {
    billId: hit.bill_id,
    billNumber: hit.bill_number,
    changeHash: hit.change_hash,
    title: hit.title ?? null,
    status: m ? statusLabel(m.status) : (row?.status ?? null),
    lastAction: hit.last_action ?? null,
    lastActionDate: hit.last_action_date ?? null,
    relevance: hit.relevance ?? null,
    state: hit.state ?? "HI",
    url: hit.url ?? null,
    textUrl: hit.text_url ?? null,
    researchUrl: hit.research_url ?? null,
  };
}

/** A stored bill refreshed from its master-list entry. */
function masterToWrite(row: BillRow, m: LegiscanMasterEntry): BillWrite {
  return {
    billId: row.bill_id,
    billNumber: m.number ?? row.bill_number,
    changeHash: m.change_hash,
    title: m.title ?? row.title,
    status: statusLabel(m.status),
    lastAction: m.last_action ?? row.last_action,
    lastActionDate: m.last_action_date ?? row.last_action_date,
    relevance: row.relevance,
    state: row.state,
    url: m.url ?? row.url,
    textUrl: row.text_url,
    researchUrl: row.research_url,
  };
}

const COMPARED: [keyof BillWrite, keyof BillRow][] = [
  ["title", "title"],
  ["status", "status"],
  ["lastAction", "last_action"],
  ["lastActionDate", "last_action_date"],
  ["textUrl", "text_url"],
  ["researchUrl", "research_url"],
];

function changedFields(next: BillWrite, row: BillRow): string[] {
  return COMPARED.filter(
    ([w, r]) => (next[w] ?? null) !== (row[r] ?? null),
  ).map(([, r]) => r);
}

function toChange(b: BillWrite, changed: string[]): BillChange {
  return {
    billId: b.billId,
    billNumber: b.billNumber,
    title: b.title ?? "",
    status: b.status,
    url: b.url ?? "",
    changed,
  };
}

export type SyncPlan = {
  inserts: BillWrite[];
  updates: BillWrite[];
  added: BillChange[];
  updated: BillChange[];
};

export function planSync(
  hits: readonly LegiscanSearchHit[],
  master: Map<number, LegiscanMasterEntry>,
  stored: readonly BillRow[],
): SyncPlan {
  const byId = new Map(stored.map((r) => [r.bill_id, r]));
  const plan: SyncPlan = { inserts: [], updates: [], added: [], updated: [] };
  const seen = new Set<number>();

  for (const hit of hits) {
    if (seen.has(hit.bill_id)) continue;
    seen.add(hit.bill_id);
    const row = byId.get(hit.bill_id);
    const next = hitToWrite(hit, master, row);
    if (!row) {
      plan.inserts.push(next);
      plan.added.push(toChange(next, []));
    } else if (row.change_hash !== next.changeHash) {
      plan.updates.push(next);
      plan.updated.push(toChange(next, changedFields(next, row)));
    }
  }

  // Tracked bills the search didn't return this time (hand-tracked, or
  // fallen out of the top results): refresh from the master list.
  for (const row of stored) {
    if (seen.has(row.bill_id)) continue;
    const m = master.get(row.bill_id);
    if (!m || m.change_hash === row.change_hash) continue;
    const next = masterToWrite(row, m);
    plan.updates.push(next);
    plan.updated.push(toChange(next, changedFields(next, row)));
  }

  return plan;
}

/** Most getBill lookups one run makes for new bills missing a status. */
export const STATUS_LOOKUP_MAX = 60;

/**
 * Fill in statuses the master list couldn't give new bills (see hitToWrite),
 * one getBill call each, capped. Updates plan.inserts and plan.added.
 */
export async function fillMissingStatuses(
  plan: SyncPlan,
  lookup: (billId: number) => Promise<number | null>,
): Promise<number> {
  let looked = 0;
  for (const b of plan.inserts) {
    if (b.status !== null || looked >= STATUS_LOOKUP_MAX) continue;
    looked++;
    const code = await lookup(b.billId).catch(() => null);
    b.status = code === null ? null : statusLabel(code);
    const change = plan.added.find((c) => c.billId === b.billId);
    if (change) change.status = b.status;
  }
  return looked;
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

function line(c: BillChange): string {
  const status = c.status ? `, ${c.status}` : "";
  return `${clip(c.title, TITLE_MAX)} (${c.billNumber}${status}): ${c.url}`;
}

/**
 * The SMS digest, split into messages under SMS_MAX characters. Empty when
 * nothing changed.
 */
export function buildDigest(
  added: readonly BillChange[],
  updated: readonly BillChange[],
  date: string,
  pageUrl = `${OPS_BASE_URL}/bill-tracker`,
): string[] {
  if (!added.length && !updated.length) return [];

  const blocks: string[] = [`UHERO Bill Tracker, ${date}`];
  if (updated.length) {
    blocks.push(`Updated (${updated.length}):`);
    for (const c of updated) blocks.push(line(c));
  }
  if (added.length) {
    blocks.push(`New (${added.length}):`);
    for (const c of added) blocks.push(line(c));
  }
  blocks.push(pageUrl);

  const messages: string[] = [];
  let current = "";
  for (const block of blocks.map((b) => clip(b, SMS_MAX))) {
    const next = current ? `${current}\n\n${block}` : block;
    if (next.length > SMS_MAX && current) {
      messages.push(current);
      current = block;
    } else {
      current = next;
    }
  }
  if (current) messages.push(current);

  if (messages.length === 1) return messages;
  return messages.map((m, i) => `(${i + 1}/${messages.length}) ${m}`);
}

export type SyncOptions = {
  /** Plan and report only: no DB writes, no texts. */
  dryRun?: boolean;
  /** Write to the DB but skip texts. */
  noSms?: boolean;
  onLog?: (msg: string) => void;
};

export async function runBillSync(
  opts: SyncOptions = {},
): Promise<SyncSummary> {
  const say = (msg: string) => {
    log.info(msg);
    opts.onLog?.(msg);
  };

  const [search, master] = await Promise.all([
    searchBills(DEFAULT_QUERY),
    getMasterList(),
  ]);
  const sessionName = master.session?.session_name ?? null;
  say(
    `LegiScan session: ${sessionName ?? "unknown"}; ${search.hits.length} of ${search.count} search hits; ${master.bills.size} bills in master list`,
  );

  const stored = await BillCollection.list();
  const plan = planSync(search.hits, master.bills, stored);
  say(`${plan.inserts.length} new, ${plan.updates.length} updated`);
  const looked = await fillMissingStatuses(plan, async (id) => {
    const bill = await getBill(id);
    return bill.status ?? null;
  });
  if (looked) say(`Looked up status for ${looked} new bill(s) via getBill`);

  const summary: SyncSummary = {
    sessionName,
    searched: search.hits.length,
    added: plan.added,
    updated: plan.updated,
    smsSent: 0,
    smsFailed: 0,
  };

  if (opts.dryRun) {
    for (const c of [...plan.added, ...plan.updated]) {
      say(
        `  ${c.billNumber}: ${c.changed.length ? c.changed.join(", ") : "new"}`,
      );
    }
    return summary;
  }

  for (const b of plan.inserts) {
    await BillCollection.insert(b, { source: "search" });
  }
  for (const b of plan.updates) {
    await BillCollection.update(b);
  }

  const digest = buildDigest(plan.added, plan.updated, hstToday());
  if (!digest.length || opts.noSms) return summary;

  const recipients = await SubscriberCollection.smsRecipients();
  say(
    `Texting ${digest.length} message(s) to ${recipients.length} subscriber(s)`,
  );
  for (const r of recipients) {
    for (const body of digest) {
      try {
        await Mailer.sms({ to: r.phone, body, userId: r.userId });
        summary.smsSent++;
      } catch (err) {
        summary.smsFailed++;
        log.error(
          { userId: r.userId, err: (err as Error).message },
          "Bill Tracker SMS failed",
        );
      }
    }
  }
  return summary;
}
