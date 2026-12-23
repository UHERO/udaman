import { formatNum } from "@/app/data/[universe]/lib/format";
import type { FreqCode } from "@/app/data/[universe]/lib/types";

import type { ChangeKind } from "./categories";

export const PRIMARY = "#1D667F";
export const ACCENT = "#F6A01B";
export const MUTED = "#9E9E9E";
/** Signed-change text colors (AA on white). */
export const POSITIVE = "#1D667F";
export const NEGATIVE = "#B4541A";

export const HF_BASE = "/data/high-frequency";
export const categoryHref = (slug: string, query = "") =>
  `${HF_BASE}/${slug}${query}`;

/** CSS variables the shared /data components read (--portal-primary …). */
export const HF_CSS_VARS = {
  "--radius": "0px",
  "--theme": PRIMARY,
  "--portal-primary": PRIMARY,
  "--portal-accent": ACCENT,
  "--portal-muted-series": MUTED,
} as React.CSSProperties;

export function formatChange(
  v: number | null | undefined,
  kind: ChangeKind,
  decimals = 1,
): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return `${sign}${formatNum(Math.abs(v), decimals)}${kind === "pct" ? "%" : ""}`;
}

export function changeColor(v: number | null | undefined): string | undefined {
  if (!v) return undefined;
  return v > 0 ? POSITIVE : NEGATIVE;
}

export const changeLabel = (kind: ChangeKind) =>
  kind === "pct" ? "% change from a year ago" : "Change from a year ago";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Fri, Nov 7, 2026" (D) · "Week ending Nov 7, 2026" (W) · "Oct 2026" (M). */
export function formatPeriod(date: string, freq: FreqCode, short = false) {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7) - 1;
  const d = +date.slice(8, 10);
  if (freq === "M") return `${MONTHS[m]} ${y}`;
  const md = `${MONTHS[m]} ${d}, ${y}`;
  if (freq === "W") return short ? md : `Week ending ${md}`;
  if (short) return md;
  const wd = WEEKDAYS[new Date(Date.UTC(y, m, d)).getUTCDay()];
  return `${wd}, ${md}`;
}

/** Today in Hawaiʻi, "YYYY-MM-DD". */
export function todayHst(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Pacific/Honolulu",
  }).format(new Date());
}

/** Days past which a series' last observation looks overdue. */
const STALE_AFTER_DAYS: Partial<Record<FreqCode, number>> = {
  D: 14,
  W: 21,
  M: 75,
};

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

export function isStale(lastDate: string, freq: FreqCode, today: string) {
  return daysBetween(lastDate, today) > (STALE_AFTER_DAYS[freq] ?? 120);
}
