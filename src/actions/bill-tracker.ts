"use server";

/**
 * Bill Tracker server actions (/bill-tracker). Ported from UHU's
 * actions/bills.tsx; the daily sync itself runs on the worker
 * (src/core/bill-tracker/sync.ts).
 */
import { revalidatePath } from "next/cache";

import BillCollection, {
  rowToBill,
  SubscriberCollection,
} from "@/core/bill-tracker/bill-collection";
import { statusLabel } from "@/core/bill-tracker/config";
import {
  getBill,
  LegiscanError,
  searchBills,
} from "@/core/bill-tracker/legiscan";
import type { Bill, NotificationSettings } from "@/core/bill-tracker/types";
import { createLogger } from "@/core/observability/logger";
import type { ActionResult } from "@/lib/action-result";
import { PermissionDeniedError } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/permissions";

const log = createLogger("actions.bill-tracker");

function failure(
  err: unknown,
  fallback: string,
): { ok: false; error: string; denied?: boolean } {
  if (err instanceof PermissionDeniedError) {
    return {
      ok: false,
      error: "You don't have access to do that.",
      denied: true,
    };
  }
  if (err instanceof LegiscanError) {
    log.warn({ err: err.message }, "LegiScan call failed");
    return { ok: false, error: `${fallback} (LegiScan is unavailable).` };
  }
  log.error({ err }, fallback);
  return { ok: false, error: fallback };
}

export type BillTrackerData = {
  bills: Bill[];
  /** Bill numbers added / changed in the last 24 hours */
  recent: { added: Bill[]; updated: Bill[] };
  settings: NotificationSettings;
};

export async function getBillTrackerData(): Promise<
  ActionResult<{ data: BillTrackerData }>
> {
  try {
    const { userId } = await requirePermission("bill-tracker", "read");
    const [rows, recent, settings] = await Promise.all([
      BillCollection.list(),
      BillCollection.recentChanges(24),
      SubscriberCollection.get(userId),
    ]);
    return {
      ok: true,
      data: {
        bills: rows.map(rowToBill),
        recent: {
          added: recent.added.map(rowToBill),
          updated: recent.updated.map(rowToBill),
        },
        settings,
      },
    };
  } catch (err) {
    return failure(err, "Failed to load bills");
  }
}

/**
 * Run a custom LegiScan search over the current session. Tracked bills come
 * back as stored (tracked: true); the rest can be tracked from the page.
 */
export async function searchLegislation(
  query: string,
): Promise<ActionResult<{ bills: Bill[]; count: number }>> {
  const q = query.trim();
  if (!q) return { ok: true, bills: [], count: 0 };
  if (q.length > 500) return { ok: false, error: "Query is too long." };
  try {
    await requirePermission("bill-tracker", "read");
    const result = await searchBills(q);
    const ids = result.hits.map((h) => h.bill_id);
    const stored = new Map(
      (await BillCollection.getByIds(ids)).map((r) => [r.bill_id, r]),
    );
    const bills = result.hits.map((h): Bill => {
      const row = stored.get(h.bill_id);
      if (row) return { ...rowToBill(row), relevance: h.relevance };
      return {
        billId: h.bill_id,
        billNumber: h.bill_number,
        changeHash: h.change_hash,
        title: h.title ?? "",
        status: null,
        lastAction: h.last_action ?? "",
        lastActionDate: h.last_action_date ?? "",
        relevance: h.relevance ?? 0,
        state: h.state ?? "HI",
        url: h.url ?? "",
        textUrl: h.text_url ?? "",
        researchUrl: h.research_url ?? "",
        tracked: false,
      };
    });
    return { ok: true, bills, count: result.count };
  } catch (err) {
    return failure(err, "Search failed");
  }
}

/** Start tracking a bill found by a custom search. */
export async function trackBill(
  bill: Bill,
): Promise<ActionResult<{ bill: Bill }>> {
  try {
    const { userId } = await requirePermission("bill-tracker", "create");
    // Status isn't in search results; fetch it (and trust LegiScan's hash).
    const detail = await getBill(bill.billId);
    // insert() is a no-op when someone already tracked it; either way the
    // stored row is what we hand back.
    await BillCollection.insert(
      {
        billId: bill.billId,
        billNumber: bill.billNumber,
        changeHash: detail.change_hash ?? bill.changeHash,
        title: bill.title || null,
        status: statusLabel(detail.status),
        lastAction: bill.lastAction || null,
        lastActionDate: bill.lastActionDate || null,
        relevance: bill.relevance ?? null,
        state: bill.state || "HI",
        url: bill.url || null,
        textUrl: bill.textUrl || null,
        researchUrl: bill.researchUrl || null,
      },
      { source: "manual", addedBy: userId || null },
    );
    const [row] = await BillCollection.getByIds([bill.billId]);
    revalidatePath("/bill-tracker");
    if (!row) return { ok: false, error: "Could not track this bill." };
    return { ok: true, bill: rowToBill(row) };
  } catch (err) {
    return failure(err, "Failed to track bill");
  }
}

const E164 = /^\+[1-9]\d{7,14}$/;

/** Normalize a phone number to E.164, assuming US (+1) for 10 digits. */
function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/[^\d]/g, "");
  const candidate = trimmed.startsWith("+")
    ? `+${digits}`
    : digits.length === 10
      ? `+1${digits}`
      : digits.length === 11 && digits.startsWith("1")
        ? `+${digits}`
        : null;
  return candidate && E164.test(candidate) ? candidate : null;
}

/** The signed-in user's own SMS digest settings. */
export async function updateNotificationSettings(
  settings: NotificationSettings,
): Promise<ActionResult<{ settings: NotificationSettings }>> {
  const phone = normalizePhone(settings.phone ?? "");
  if (phone === null) {
    return {
      ok: false,
      error: "Enter a valid phone number, e.g. 808-555-1234 or +18085551234.",
    };
  }
  if (settings.smsEnabled && !phone) {
    return { ok: false, error: "A phone number is required for text alerts." };
  }
  try {
    const { userId } = await requirePermission("bill-tracker", "update");
    if (!userId) return { ok: false, error: "Not signed in." };
    const next = { phone, smsEnabled: Boolean(settings.smsEnabled) };
    await SubscriberCollection.upsert(userId, next);
    return { ok: true, settings: next };
  } catch (err) {
    return failure(err, "Failed to save notification settings");
  }
}
