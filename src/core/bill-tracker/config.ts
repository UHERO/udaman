/**
 * Bill Tracker configuration: the default LegiScan query, status labels, and
 * the Hawaii legislative session calendar. Pure data + pure functions — safe
 * to import from client components, the worker, and bun tests.
 *
 * ── Before each session ─────────────────────────────────────────────────
 * Add the session's deadlines to SESSION_CALENDARS (from the Legislature's
 * official calendar, https://www.capitol.hawaii.gov/)
 * and clear `provisional` once the dates are confirmed. Nothing else needs
 * to change: LegiScan's search and master list follow the current session
 * on their own.
 */

import type { SearchTerm } from "./types";

/** Default search terms: what the daily sync follows and the page starts on. */
export const QUERY_TERMS: readonly string[] = [
  "UHERO",
  "economic research organization",
  "task force",
  "working group",
  "University of Hawaii",
  "Maui Wildfire Exposure Study",
  "Lahaina wildfire",
];

export function defaultTerms(): SearchTerm[] {
  return QUERY_TERMS.map((value) => ({
    value,
    mode: "optional",
    operator: "OR",
  }));
}

/**
 * Build a LegiScan full-text query from search chips.
 * See https://legiscan.com/fulltext-search for the syntax.
 *
 * Required (+) and excluded (-) terms carry their own prefix, so no boolean
 * operator is written before them; optional terms are joined with the
 * operator chosen on the preceding chip (OR by default).
 */
export function buildQueryString(terms: readonly SearchTerm[]): string {
  const live = terms.filter((t) => t.value.trim());
  return live
    .map((term, idx) => {
      const quoted = `"${term.value.trim().replace(/"/g, "")}"`;
      const formatted =
        term.mode === "required"
          ? `+${quoted}`
          : term.mode === "excluded"
            ? `-${quoted}`
            : quoted;
      if (idx === 0) return formatted;
      const op =
        term.mode === "optional" ? (live[idx - 1].operator ?? "OR") : "";
      return op ? `${op} ${formatted}` : formatted;
    })
    .join(" ");
}

export const DEFAULT_QUERY = buildQueryString(defaultTerms());

/** LegiScan status codes → labels (https://legiscan.com/gaits/documentation/legiscan). */
export const BILL_STATUS: Record<string, string> = {
  "0": "Pre-filed/pre-introduction",
  "1": "Introduced",
  "2": "Engrossed",
  "3": "Enrolled",
  "4": "Passed",
  "5": "Vetoed",
  "6": "Failed",
  "7": "Override",
  "8": "Chaptered",
  "9": "Refer",
  "10": "Report Pass",
  "11": "Report DNP",
  "12": "Draft",
};

export function statusLabel(code: number | string | null | undefined): string {
  return BILL_STATUS[String(code ?? "0")] ?? BILL_STATUS["0"];
}

// ─── Session calendar ────────────────────────────────────────────────

export type SessionCalendar = {
  year: number;
  /** Dates not yet confirmed against the Legislature's published calendar */
  provisional: boolean;
  /** "YYYY-MM-DD" → deadline, in date order */
  deadlines: Record<string, string>;
};

/**
 * Regular-session deadlines by year.
 *
 * 2026 is the Legislature's published calendar. (UHU had carried the 2025
 * dates forward under a 2026 label.)
 *
 * 2027 is the Legislature's published calendar (added 2026-12-24). It has
 * no second lateral deadline and adds a separate budget crossover.
 */
export const SESSION_CALENDARS: readonly SessionCalendar[] = [
  {
    year: 2026,
    provisional: false,
    deadlines: {
      "2026-01-21": "Opening Day",
      "2026-01-28": "Bill Introduction Deadline",
      "2026-03-06": "First Decking",
      "2026-03-12": "First Crossover",
      "2026-03-30": "Second Lateral",
      "2026-04-10": "Second Decking",
      "2026-04-16": "Second Crossover",
      "2026-04-29": "Final Decking (Non-Fiscal Bills)",
      "2026-05-01": "Final Decking (Fiscal Bills)",
      "2026-05-08": "Sine Die",
    },
  },
  {
    year: 2027,
    provisional: false,
    deadlines: {
      "2027-01-20": "Opening Day",
      "2027-01-27": "Bill Introduction Deadline",
      "2027-03-05": "First Decking",
      "2027-03-11": "First Crossover",
      "2027-03-17": "Budget Crossover",
      "2027-04-09": "Second Decking",
      "2027-04-15": "Second Crossover",
      "2027-04-28": "Final Decking (Non-Fiscal Bills)",
      "2027-04-30": "Final Decking (Fiscal Bills)",
      "2027-05-07": "Sine Die",
    },
  },
];

/**
 * The session to show on a date: the first one that hasn't adjourned yet,
 * so once sine die passes the page already counts down to the next session.
 * After the last known session, that one stays up (add the next calendar!).
 */
export function calendarFor(today: string): SessionCalendar | null {
  const sorted = [...SESSION_CALENDARS].sort((a, b) => a.year - b.year);
  return (
    sorted.find((c) => {
      const dates = Object.keys(c.deadlines);
      return dates.length > 0 && dates[dates.length - 1] >= today;
    }) ??
    sorted.at(-1) ??
    null
  );
}

/** First deadline on or after `today`, or null once the session is over. */
export function nextDeadline(
  calendar: SessionCalendar | null,
  today: string,
): string | null {
  if (!calendar) return null;
  return Object.keys(calendar.deadlines).find((d) => d >= today) ?? null;
}

export type SessionPhase = "before" | "in-session" | "after";

export function sessionPhase(
  calendar: SessionCalendar | null,
  today: string,
): SessionPhase {
  const dates = Object.keys(calendar?.deadlines ?? {});
  if (!dates.length || today < dates[0]) return "before";
  if (today > dates[dates.length - 1]) return "after";
  return "in-session";
}

/**
 * Hawaii's bills carry over only from the first (odd) year of a biennium to
 * the second, so "carried over" bills are only worth showing in even years.
 */
export function hasCarryover(year: number): boolean {
  return year % 2 === 0;
}
