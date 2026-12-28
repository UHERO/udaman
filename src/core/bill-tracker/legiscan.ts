/**
 * LegiScan API client (https://legiscan.com/gaits/documentation/legiscan).
 *
 * Every call is scoped to Hawaii and LegiScan's *current* session, so the
 * tracker moves to a new session by itself once LegiScan opens it (usually
 * when the first bills are prefiled in December/January).
 *
 * Needs LEGISCAN_KEY. The key travels in the query string, so never log a
 * request URL.
 */

import { createLogger } from "@/core/observability/logger";

const log = createLogger("bill-tracker.legiscan");

const API = "https://api.legiscan.com/";
const STATE = "HI";
const TIMEOUT_MS = 30_000;

/** One hit from `getSearch`. */
export type LegiscanSearchHit = {
  relevance: number;
  state: string;
  bill_number: string;
  bill_id: number;
  change_hash: string;
  url: string;
  text_url: string;
  research_url: string;
  last_action_date: string;
  last_action: string;
  title: string;
};

/** One entry of `getMasterList`. */
export type LegiscanMasterEntry = {
  bill_id: number;
  number: string;
  change_hash: string;
  url: string;
  status_date: string | null;
  status: number;
  last_action_date: string | null;
  last_action: string | null;
  title: string;
  description: string | null;
};

export type LegiscanSession = {
  session_id: number;
  session_name: string;
  year_start: number;
  year_end: number;
};

export type MasterList = {
  session: LegiscanSession | null;
  bills: Map<number, LegiscanMasterEntry>;
};

export type SearchResult = {
  hits: LegiscanSearchHit[];
  /** Total matches LegiScan reports (hits holds at most one page of 50). */
  count: number;
};

export class LegiscanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegiscanError";
  }
}

function apiKey(): string {
  const key = process.env.LEGISCAN_KEY;
  if (!key) throw new LegiscanError("LEGISCAN_KEY is not set");
  return key;
}

async function call<T>(op: string, params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams({ key: apiKey(), op, ...params });
  let res: Response;
  try {
    res = await fetch(`${API}?${qs}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    log.error({ op, err: (err as Error).message }, "LegiScan request failed");
    throw new LegiscanError(`LegiScan ${op} request failed`);
  }
  if (!res.ok) {
    throw new LegiscanError(`LegiScan ${op} returned HTTP ${res.status}`);
  }
  const body = (await res.json()) as {
    status?: string;
    alert?: { message?: string };
  } & T;
  if (body.status !== "OK") {
    throw new LegiscanError(
      `LegiScan ${op}: ${body.alert?.message ?? body.status ?? "unknown error"}`,
    );
  }
  return body;
}

/**
 * LegiScan returns lists as objects keyed "0", "1", … next to a metadata key
 * ("summary" / "session"). Keep only the numbered entries.
 */
export function numberedEntries<T>(obj: Record<string, unknown>): T[] {
  return Object.entries(obj)
    .filter(([k]) => /^\d+$/.test(k))
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, v]) => v as T);
}

/** Full-text search of the current Hawaii session (first page, by relevance). */
export async function searchBills(query: string): Promise<SearchResult> {
  const body = await call<{ searchresult: Record<string, unknown> }>(
    "getSearch",
    { state: STATE, query },
  );
  const summary = body.searchresult.summary as { count?: number } | undefined;
  const hits = numberedEntries<LegiscanSearchHit>(body.searchresult);
  return { hits, count: summary?.count ?? hits.length };
}

/** Every bill in the current Hawaii session, with status codes. */
export async function getMasterList(): Promise<MasterList> {
  const body = await call<{ masterlist: Record<string, unknown> }>(
    "getMasterList",
    { state: STATE },
  );
  const bills = new Map<number, LegiscanMasterEntry>();
  for (const entry of numberedEntries<LegiscanMasterEntry>(body.masterlist)) {
    bills.set(entry.bill_id, entry);
  }
  return {
    session: (body.masterlist.session as LegiscanSession | undefined) ?? null,
    bills,
  };
}

/** One bill's detail record (status code, history, sponsors, …). */
export async function getBill(
  billId: number,
): Promise<{ bill_id: number; status: number; change_hash: string }> {
  const body = await call<{
    bill: { bill_id: number; status: number; change_hash: string };
  }>("getBill", { id: String(billId) });
  return body.bill;
}
