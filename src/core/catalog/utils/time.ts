import {
  addMonths,
  addQuarters,
  addYears,
  differenceInDays,
  format,
  fromUnixTime,
  isAfter,
  isValid,
  parseISO,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from "date-fns";

/* Functions for generating date lists for use in tables, charts, etc. Initially used in CPI-RPP portal */

function generateDates(
  startDate: Date,
  endDate: Date,
  frequency: string, // "M" | "Q" | "A"
  formatString?: string,
): string[] {
  if (
    !startDate ||
    !endDate ||
    isNaN(startDate.getTime()) ||
    isNaN(endDate.getTime())
  ) {
    throw new Error("generateDates: invalid dates passed as arguments");
  }

  if (isAfter(startDate, endDate)) {
    throw new Error(
      "generateDates: startDate must be before or equal to endDate",
    );
  }

  switch (frequency) {
    case "M":
      return generateMonths(startDate, endDate, formatString);
    case "Q":
      return generateQuarters(startDate, endDate, formatString);
    case "A":
      return generateYears(startDate, endDate, formatString);
    default:
      return generateMonths(startDate, endDate, formatString);
  }
}

function generateMonths(
  startDate: Date,
  endDate: Date,
  formatString: string = "yyyy-MM",
): string[] {
  const months: string[] = [];
  let current = startOfMonth(startDate);
  const end = startOfMonth(endDate);

  while (!isAfter(current, end)) {
    months.push(format(current, formatString));
    current = addMonths(current, 1);
  }

  return months;
}

function generateQuarters(
  startDate: Date,
  endDate: Date,
  formatString: string = "yyyy-'Q'Q",
): string[] {
  const quarters: string[] = [];
  let current = startOfQuarter(startDate);
  const end = startOfQuarter(endDate);

  while (!isAfter(current, end)) {
    quarters.push(format(current, formatString));
    current = addQuarters(current, 1);
  }

  return quarters;
}

function generateYears(
  startDate: Date,
  endDate: Date,
  formatString: string = "yyyy",
): string[] {
  const years: string[] = [];
  let current = startOfYear(startDate);
  const end = startOfYear(endDate);

  while (!isAfter(current, end)) {
    years.push(format(current, formatString));
    current = addYears(current, 1);
  }

  return years;
}

/**
 * MySQL DATE columns are calendar dates with no time zone, but the driver
 * materializes them as JS Dates at UTC midnight. Formatting those through
 * local-time APIs (date-fns `format`, `toLocaleDateString`) shifts them back
 * a day anywhere west of UTC — always go through these helpers instead.
 */

/** DATE-column value → "yyyy-MM-dd" string, using the UTC calendar day. */
function isoDate(date: Date | string): string {
  return typeof date === "string"
    ? date.slice(0, 10)
    : date.toISOString().slice(0, 10);
}

/** DATE-column value → a local Date on the same calendar day, safe for date-fns `format`. */
function utcDay(date: Date | string): Date {
  const [y, m, d] = isoDate(date).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Format a DATE-column value at a series' native frequency resolution:
 * year → "2025", quarter → "2025Q1", month → "2025-01", anything else
 * (semi/week/day/unknown) → "yyyy-MM-dd". Accepts full frequency names
 * ("month") or letter codes ("M").
 */
function freqDate(date: Date | string, freq?: string | null): string {
  const iso = isoDate(date);
  switch (freq?.toLowerCase()) {
    case "year":
    case "annual":
    case "a":
      return iso.slice(0, 4);
    case "quarter":
    case "q": {
      const q = Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1;
      return `${iso.slice(0, 4)}Q${q}`;
    }
    case "month":
    case "m":
      return iso.slice(0, 7);
    default:
      return iso;
  }
}

/** Try to keep display formats consistent across all systems */
const uheroDate = (date: Date | string, freq?: string) => {
  const day = utcDay(date);
  switch (freq) {
    case "M":
      return format(day, "MMM yyyy");
    case "Q":
      return format(day, "yyyy QQQ");
    case "A":
      return format(day, "yyyy");
    default:
      return format(day, "yyyy-MM-dd");
  }
};

/**
 * ── HST timestamp convention ─────────────────────────────────────────
 * DATETIME columns store Hawaii wall-clock time (stamped by SQL NOW();
 * both dev and prod MariaDB run with time_zone = SYSTEM = Pacific/Honolulu,
 * and Hawaii has no DST so the offset is a fixed -10:00). The driver anchors
 * whatever it reads as UTC, so a stored "2026-07-22 21:01" arrives as a JS
 * Date claiming 21:01Z — the Date's *UTC* fields ARE the Hawaii wall-clock,
 * and any serialized ISO string's "Z" suffix is a lie.
 *
 * Rules:
 *  - Display DATETIME values via formatHst/formatHstTimestamp — never through
 *    locale-aware APIs (toLocaleString, date-fns format on the raw Date).
 *  - Elapsed-time math: convert to a true instant with hstToInstant first.
 *  - Writing from JS: never pass a raw Date as a DATETIME param (the driver
 *    serializes its UTC representation, 10h ahead of NOW()) — use toHstSql,
 *    or just SQL NOW().
 */

const HST_OFFSET_MS = 10 * 60 * 60 * 1000;

/**
 * DATETIME-column value → a local Date carrying the same wall-clock fields,
 * safe for date-fns `format` on any machine. Accepts the driver's UTC-anchored
 * Date, its serialized ISO string, or a naive "YYYY-MM-DD HH:MM:SS" string.
 */
function hstFields(dbValue: Date | string): Date {
  if (typeof dbValue === "string") {
    const m = dbValue.match(
      /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/,
    );
    if (m && !/(?:[Zz]|[+-]\d{2}:?\d{2})$/.test(dbValue)) {
      // Naive wall-clock string — take the fields as-is.
      return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? "0"));
    }
    dbValue = new Date(dbValue);
  }
  return new Date(
    dbValue.getUTCFullYear(),
    dbValue.getUTCMonth(),
    dbValue.getUTCDate(),
    dbValue.getUTCHours(),
    dbValue.getUTCMinutes(),
    dbValue.getUTCSeconds(),
  );
}

/** DATETIME-column value (HST wall-clock) → the true epoch instant it names. */
function hstToInstant(dbValue: Date | string): Date {
  const d = typeof dbValue === "string" ? new Date(dbValue) : dbValue;
  return new Date(d.getTime() + HST_OFFSET_MS);
}

/** True instant (Date or epoch ms) → "YYYY-MM-DD HH:MM:SS.mmm" HST wall-clock,
 *  for writing into a DATETIME column alongside NOW()-stamped values.
 *  Milliseconds are included; columns without fractional precision truncate. */
function toHstSql(instant: Date | number): string {
  const ms = typeof instant === "number" ? instant : instant.getTime();
  return new Date(ms - HST_OFFSET_MS)
    .toISOString()
    .slice(0, 23)
    .replace("T", " ");
}

/** Current Hawaii calendar date as "YYYY-MM-DD". */
function hstToday(): string {
  return new Date(Date.now() - HST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Format a DATETIME-column value (HST wall-clock) with a date-fns pattern. */
function formatHst(
  dbValue: Date | string | null | undefined,
  fmt: string = "yyyy-MM-dd HH:mm",
): string {
  if (!dbValue) return "-";
  const w = hstFields(dbValue);
  if (isNaN(w.getTime())) return "-";
  return format(w, fmt);
}

/** Compact d / m / y code for a day count, as in the series table's Age
 * column: days under 100, then months (30-day) under 10, then years
 * (rounded up from .8). Taken from JP's ruby version. Unsure why they
 * settled on the 100 day and 10 month intervals.
 */
function ageCodeFromDays(days: number, padDays = false): string {
  const months = Math.round(days / 30.0);
  if (days < 100) {
    return `${padDays ? days.toString().padStart(2, "0") : days}d`;
  }
  if (months < 10) return `${months}m`;
  let years = days / 365.0;
  years = years % 1 < 0.8 ? Math.floor(years) : Math.floor(years) + 1;
  years = years === 0 ? 1 : years;
  return `${years}y`;
}

/** Generates the age field in series table. */
function dpAgeCode(updatedAt: string | Date | null, pseudoHistory: boolean) {
  if (updatedAt == null) return "-";
  const now = new Date();
  const createdAt = hstToInstant(updatedAt);
  const days = Math.max(0, differenceInDays(now, createdAt));
  const prefix = pseudoHistory ? "*" : "";
  return prefix + ageCodeFromDays(days, true);
}

function formatRuntime(runtimeSeconds: number | null): string {
  if (runtimeSeconds === null) return "-";
  return `${runtimeSeconds.toFixed(2)}s`;
}

function dateTimestamp(seconds: number | undefined | null): string {
  if (seconds === undefined || seconds === null) return "-";
  const date = fromUnixTime(Number(seconds));
  return date.toLocaleString("en-US", {
    timeZone: "Pacific/Honolulu",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Ensure datestring is in standard yyyy-mm-dd format. If optional array provided, ensures date exists in array. */
function isValidDate(dateString: string, dateArr?: string[]) {
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(dateString)) return false;

  const date = parseISO(dateString);
  if (!isValid(date)) return false;

  return dateArr ? dateArr.includes(dateString) : true;
}

/** Add n months to a YYYY-MM-DD date string using date-fns. */
function addMonthsStr(dateStr: string, n: number): string {
  return format(addMonths(parseISO(dateStr), n), "yyyy-MM-dd");
}

/** Add n days to a YYYY-MM-DD date string. */
function addDaysStr(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Calendar days from `b` to `a` (a - b), as an integer. */
function daysBetweenStr(a: string, b: string): number {
  const da = new Date(a + "T00:00:00");
  const db = new Date(b + "T00:00:00");
  return Math.round((da.getTime() - db.getTime()) / 86400000);
}

/**
 * Format a DATETIME-column value (HST wall-clock) with relative day labels.
 * Returns "Today, HH:mm", "Yesterday, HH:mm", or "yyyy/MM/dd, HH:mm",
 * where "Today" means the current Hawaii calendar day.
 */
function formatHstTimestamp(dateInput: Date | string | null): string {
  if (!dateInput) return "-";
  const w = hstFields(dateInput);
  if (isNaN(w.getTime())) return "-";
  const time = format(w, "HH:mm");
  const day = format(w, "yyyy-MM-dd");
  const today = hstToday();
  if (day === today) return `Today, ${time}`;
  if (day === addDaysStr(today, -1)) return `Yesterday, ${time}`;
  return `${format(w, "yyyy/MM/dd")}, ${time}`;
}

export {
  generateDates,
  isoDate,
  utcDay,
  freqDate,
  uheroDate,
  hstFields,
  hstToInstant,
  toHstSql,
  hstToday,
  formatHst,
  dpAgeCode,
  ageCodeFromDays,
  formatRuntime,
  formatHstTimestamp,
  dateTimestamp,
  isValidDate,
  addMonthsStr,
  addDaysStr,
  daysBetweenStr,
};
