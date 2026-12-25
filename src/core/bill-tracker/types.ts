/**
 * Bill Tracker types shared by the server (sync job, actions) and the page.
 * Pure types only — safe to import from client components.
 */

/** A bill as the page renders it: a tracked_bills row, or a search hit. */
export type Bill = {
  billId: number;
  billNumber: string;
  changeHash: string;
  title: string;
  status: string | null;
  lastAction: string;
  /** LegiScan "YYYY-MM-DD" */
  lastActionDate: string;
  relevance: number;
  state: string;
  url: string;
  textUrl: string;
  researchUrl: string;
  /** Whether the bill is in tracked_bills. Search hits that aren't are false. */
  tracked: boolean;
  source?: "search" | "manual";
  /** HST wall-clock DATETIME values (see @catalog/utils/time) */
  createdAt?: string | null;
  updatedAt?: string | null;
};

/** What changed on a bill during a sync, for the digest and the UI. */
export type BillChange = {
  billId: number;
  billNumber: string;
  title: string;
  status: string | null;
  url: string;
  /** Field names that differ from the stored row (empty for new bills) */
  changed: string[];
};

export type SyncSummary = {
  sessionName: string | null;
  searched: number;
  added: BillChange[];
  updated: BillChange[];
  smsSent: number;
  smsFailed: number;
};

export type TermMode = "optional" | "required" | "excluded";
export type TermOperator = "AND" | "OR" | "ADJ" | "NEAR";

export type SearchTerm = {
  value: string;
  mode: TermMode;
  operator?: TermOperator;
};

export type NotificationSettings = {
  phone: string;
  smsEnabled: boolean;
};
