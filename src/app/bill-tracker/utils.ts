import type { SessionCalendar } from "@/core/bill-tracker/config";
import type { Bill } from "@/core/bill-tracker/types";

export type SortKey = "date" | "relevance" | "number" | "status" | "change";
export type ChangeMark = "new" | "updated";
export type SortDir = "asc" | "desc";
export type Sort = { key: SortKey; dir: SortDir };

export const DEFAULT_SORT: Sort = { key: "date", dir: "desc" };

/** How far along a bill is, from its LegiScan status label. */
export type StatusTone = "draft" | "moving" | "passed" | "law" | "stopped";

const STATUS_TONES: Record<string, StatusTone> = {
  Draft: "draft",
  "Pre-filed/pre-introduction": "draft",
  Introduced: "moving",
  Refer: "moving",
  "Report Pass": "moving",
  Engrossed: "moving",
  Enrolled: "passed",
  Passed: "passed",
  Override: "passed",
  Chaptered: "law",
  "Report DNP": "stopped",
  Failed: "stopped",
  Vetoed: "stopped",
};

export function statusTone(status: string | null): StatusTone | null {
  return status ? (STATUS_TONES[status] ?? "draft") : null;
}

/** Sort rank by progress: no status, drafts, moving, passed, law, stopped. */
export function statusRank(status: string | null): number {
  const order: StatusTone[] = ["draft", "moving", "passed", "law", "stopped"];
  const tone = statusTone(status);
  return tone ? order.indexOf(tone) : -1;
}

/** Year of a LegiScan "YYYY-MM-DD" date, without going through Date. */
export function billYear(b: Bill): number | null {
  const y = Number(b.lastActionDate?.slice(0, 4));
  return Number.isFinite(y) && y > 0 ? y : null;
}

export function availableYears(bills: readonly Bill[]): number[] {
  const years = new Set<number>();
  for (const b of bills) {
    const y = billYear(b);
    if (y) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

export function isCarriedOver(b: Bill): boolean {
  return /carried over/i.test(b.lastAction ?? "");
}

/** Most recent deadline on or before `today` — "active" bills moved since. */
export function lastPassedDeadline(
  calendar: SessionCalendar | null,
  today: string,
): string | null {
  if (!calendar) return null;
  const past = Object.keys(calendar.deadlines).filter((d) => d <= today);
  return past.at(-1) ?? null;
}

export type BillFilter = {
  /** null = all years */
  year: number | null;
  /** In an even year, also show the odd year's bills marked carried over */
  includeCarriedOver: boolean;
  /** Only bills with an action on/after this date */
  activeSince: string | null;
  text: string;
};

export function filterBills(bills: readonly Bill[], f: BillFilter): Bill[] {
  const q = f.text.trim().toLowerCase();
  return bills.filter((b) => {
    if (f.year !== null) {
      const y = billYear(b);
      const carried =
        f.includeCarriedOver && y === f.year - 1 && isCarriedOver(b);
      if (y !== f.year && !carried) return false;
    }
    if (f.activeSince && !(b.lastActionDate >= f.activeSince)) return false;
    if (q) {
      const hay = [b.billNumber, b.title, b.lastAction, b.status ?? ""]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Bill numbers sort by chamber then numerically: HB2 < HB10 < SB1. */
function numberKey(b: Bill): [string, number] {
  const m = b.billNumber.match(/^([A-Z]+)(\d+)/i);
  return m ? [m[1].toUpperCase(), Number(m[2])] : [b.billNumber, 0];
}

function compareNumber(a: Bill, b: Bill): number {
  const [pa, na] = numberKey(a);
  const [pb, nb] = numberKey(b);
  return pa.localeCompare(pb) || na - nb;
}

const CHANGE_RANK: Record<ChangeMark, number> = { updated: 1, new: 2 };

/**
 * Sorts by `sort`, ties falling back to bill number. `markOf` gives a bill's
 * New/Updated mark for the "change" key: descending puts New first, then
 * Updated, then unchanged bills.
 */
export function sortBills(
  bills: readonly Bill[],
  sort: Sort,
  markOf: (bill: Bill) => ChangeMark | undefined = () => undefined,
): Bill[] {
  const changeRank = (b: Bill) => {
    const mark = markOf(b);
    return mark ? CHANGE_RANK[mark] : 0;
  };
  // Ascending comparators.
  const compare: Record<SortKey, (a: Bill, b: Bill) => number> = {
    number: compareNumber,
    date: (a, b) => a.lastActionDate.localeCompare(b.lastActionDate),
    relevance: (a, b) => a.relevance - b.relevance,
    status: (a, b) => statusRank(a.status) - statusRank(b.status),
    change: (a, b) => changeRank(a) - changeRank(b),
  };
  const cmp = compare[sort.key];
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...bills].sort((a, b) => sign * cmp(a, b) || compareNumber(a, b));
}

/**
 * Column-header click: a new column starts in its natural direction (newest,
 * most relevant, furthest along first; numbers ascending), the same column
 * flips.
 */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) {
    return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  }
  return { key, dir: key === "number" ? "asc" : "desc" };
}
