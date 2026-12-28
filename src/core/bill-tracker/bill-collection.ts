import { mysql } from "@database/mysql";

import type { Bill, NotificationSettings } from "./types";

/** tracked_bills row as the driver returns it. */
export type BillRow = {
  bill_id: number;
  bill_number: string;
  change_hash: string;
  title: string | null;
  status: string | null;
  last_action: string | null;
  last_action_date: string | null;
  relevance: number | null;
  state: string | null;
  url: string | null;
  text_url: string | null;
  research_url: string | null;
  source: string;
  added_by: number | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
};

/** Fields a sync or "Track bill" writes. */
export type BillWrite = {
  billId: number;
  billNumber: string;
  changeHash: string;
  title: string | null;
  status: string | null;
  lastAction: string | null;
  lastActionDate: string | null;
  relevance: number | null;
  state: string | null;
  url: string | null;
  textUrl: string | null;
  researchUrl: string | null;
};

/** DATETIME values stay HST wall-clock strings; the page formats them. */
function wallClock(v: Date | string | null): string | null {
  if (!v) return null;
  return typeof v === "string" ? v : v.toISOString();
}

export function rowToBill(r: BillRow): Bill {
  return {
    billId: r.bill_id,
    billNumber: r.bill_number,
    changeHash: r.change_hash,
    title: r.title ?? "",
    status: r.status,
    lastAction: r.last_action ?? "",
    lastActionDate: r.last_action_date ?? "",
    relevance: r.relevance ?? 0,
    state: r.state ?? "HI",
    url: r.url ?? "",
    textUrl: r.text_url ?? "",
    researchUrl: r.research_url ?? "",
    tracked: true,
    source: r.source === "manual" ? "manual" : "search",
    createdAt: wallClock(r.created_at),
    updatedAt: wallClock(r.updated_at),
  };
}

class BillCollection {
  static async list(): Promise<BillRow[]> {
    return mysql<BillRow>`
      SELECT * FROM tracked_bills
      ORDER BY last_action_date DESC, bill_id DESC
    `;
  }

  static async getByIds(ids: readonly number[]): Promise<BillRow[]> {
    if (!ids.length) return [];
    return mysql<BillRow>`
      SELECT * FROM tracked_bills WHERE bill_id IN ${mysql([...ids])}
    `;
  }

  static async allIds(): Promise<number[]> {
    const rows = await mysql<{ bill_id: number }>`
      SELECT bill_id FROM tracked_bills
    `;
    return rows.map((r) => r.bill_id);
  }

  /** Bills added or changed within the last `hours`. */
  static async recentChanges(hours = 24): Promise<{
    added: BillRow[];
    updated: BillRow[];
  }> {
    // A bill added inside the window counts as new even if it also changed.
    const rows = await mysql<BillRow & { is_new: number }>`
      SELECT *, created_at >= NOW() - INTERVAL ${hours} HOUR AS is_new
      FROM tracked_bills
      WHERE created_at >= NOW() - INTERVAL ${hours} HOUR
         OR updated_at >= NOW() - INTERVAL ${hours} HOUR
      ORDER BY bill_number
    `;
    return {
      added: rows.filter((r) => Number(r.is_new) === 1),
      updated: rows.filter((r) => Number(r.is_new) !== 1),
    };
  }

  /**
   * Insert a bill. Returns false when it already exists (left untouched).
   */
  static async insert(
    b: BillWrite,
    opts: { source: "search" | "manual"; addedBy?: number | null },
  ): Promise<boolean> {
    const rows = await mysql<{ n: number }>`
      SELECT COUNT(*) AS n FROM tracked_bills WHERE bill_id = ${b.billId}
    `;
    if (Number(rows[0]?.n) > 0) return false;
    await mysql`
      INSERT INTO tracked_bills
        (bill_id, bill_number, change_hash, title, status, last_action,
         last_action_date, relevance, state, url, text_url, research_url,
         source, added_by, created_at)
      VALUES
        (${b.billId}, ${b.billNumber}, ${b.changeHash}, ${b.title},
         ${b.status}, ${b.lastAction}, ${b.lastActionDate}, ${b.relevance},
         ${b.state}, ${b.url}, ${b.textUrl}, ${b.researchUrl},
         ${opts.source}, ${opts.addedBy ?? null}, NOW())
    `;
    return true;
  }

  /** Overwrite a bill's LegiScan fields and stamp updated_at. */
  static async update(b: BillWrite): Promise<void> {
    await mysql`
      UPDATE tracked_bills SET
        bill_number = ${b.billNumber},
        change_hash = ${b.changeHash},
        title = ${b.title},
        status = ${b.status},
        last_action = ${b.lastAction},
        last_action_date = ${b.lastActionDate},
        relevance = ${b.relevance},
        state = ${b.state},
        url = ${b.url},
        text_url = ${b.textUrl},
        research_url = ${b.researchUrl},
        updated_at = NOW()
      WHERE bill_id = ${b.billId}
    `;
  }
}

export default BillCollection;

// ─── SMS subscribers ─────────────────────────────────────────────────

export class SubscriberCollection {
  static async get(userId: number): Promise<NotificationSettings> {
    const rows = await mysql<{ phone: string; sms_enabled: number }>`
      SELECT phone, sms_enabled FROM bill_tracker_subscribers
      WHERE user_id = ${userId}
    `;
    const r = rows[0];
    return { phone: r?.phone ?? "", smsEnabled: Boolean(r?.sms_enabled) };
  }

  static async upsert(
    userId: number,
    settings: NotificationSettings,
  ): Promise<void> {
    await mysql`
      INSERT INTO bill_tracker_subscribers
        (user_id, phone, sms_enabled, created_at, updated_at)
      VALUES
        (${userId}, ${settings.phone}, ${settings.smsEnabled ? 1 : 0},
         NOW(), NOW())
      ON DUPLICATE KEY UPDATE
        phone = VALUES(phone),
        sms_enabled = VALUES(sms_enabled),
        updated_at = NOW()
    `;
  }

  /** Opted-in subscribers whose account still exists. */
  static async smsRecipients(): Promise<{ userId: number; phone: string }[]> {
    const rows = await mysql<{ user_id: number; phone: string }>`
      SELECT s.user_id, s.phone
      FROM bill_tracker_subscribers s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.sms_enabled = 1 AND s.phone <> ''
    `;
    return rows.map((r) => ({ userId: r.user_id, phone: r.phone }));
  }
}
