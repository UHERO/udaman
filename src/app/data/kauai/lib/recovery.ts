/**
 * Lowell Recovery tab (/data/kauai): what it shows and the server-side
 * loader. Unlike the category pages this one mixes frequencies: each
 * indicator is fetched at the highest frequency its source publishes
 * (daily / weekly where it exists, monthly otherwise; nothing is
 * interpolated) and compared with the same period a year earlier.
 *
 * Year-ago is a fixed offset on the date grid (52 weeks, 364 days, 12
 * months), computed here: the API returns no pc1 for weekly series.
 */
import "server-only";

import { fetchKauaiSeries } from "@/actions/data-portal/kauai";
import type { KauaiSeriesData } from "@/actions/data-portal/kauai";
import { createDateArray } from "@/app/data/[universe]/lib/dates";
import type { FreqCode } from "@/app/data/[universe]/lib/types";
import {
  change,
  lastIndex,
  movingAverage,
  shift,
  YEAR_LAG,
} from "@/app/data/high-frequency/lib/transforms";
import type { Values } from "@/app/data/high-frequency/lib/transforms";

import { STORM } from "./storm";

/** First date charted, per frequency (about a quarter before the storm). */
const WINDOW_START: Partial<Record<FreqCode, string>> = {
  D: "2026-06-07",
  W: "2026-06-06",
  M: "2026-01-01",
};

type RecoveryFreq = "D" | "W" | "M";

interface IndicatorDef {
  key: string;
  /** udaman name without frequency. */
  base: string;
  freq: RecoveryFreq;
  title: string;
  /** What one observation is: "per week", "7-day average", … */
  basis?: string;
  /** Trailing moving average (periods) applied before comparing. */
  smooth?: number;
  /** false for claims and unemployment: a rise is bad news. */
  higherIsBetter: boolean;
}

const WEEKLY: IndicatorDef[] = [
  {
    key: "passengers-w",
    base: "VAPDMNS@KAU",
    freq: "W",
    title: "Domestic Passenger Arrivals",
    basis: "per week",
    higherIsBetter: true,
  },
  {
    key: "passengers-d",
    base: "VAPDMNS@KAU",
    freq: "D",
    title: "Domestic Passenger Arrivals",
    basis: "per day, 7-day average",
    smooth: 7,
    higherIsBetter: true,
  },
  {
    key: "continuing-claims",
    base: "UICCNS@KAU",
    freq: "W",
    title: "Continuing Unemployment Claims",
    higherIsBetter: false,
  },
  {
    key: "initial-claims",
    base: "UIICNS@KAU",
    freq: "W",
    title: "Initial Unemployment Claims",
    higherIsBetter: false,
  },
];

const MONTHLY: IndicatorDef[] = [
  {
    key: "payrolls",
    base: "E_NFNS@KAU",
    freq: "M",
    title: "Nonfarm Payroll Jobs",
    higherIsBetter: true,
  },
  {
    key: "visitor-spending",
    base: "VEXPNS@KAU",
    freq: "M",
    title: "Visitor Spending",
    higherIsBetter: true,
  },
  {
    key: "visitor-arrivals",
    base: "VISNS@KAU",
    freq: "M",
    title: "Visitor Arrivals",
    higherIsBetter: true,
  },
  {
    key: "visitor-census",
    base: "VADCNS@KAU",
    freq: "M",
    title: "Average Daily Visitor Census",
    higherIsBetter: true,
  },
  {
    key: "hotel-occupancy",
    base: "OCUP%NS@KAU",
    freq: "M",
    title: "Hotel Occupancy Rate",
    higherIsBetter: true,
  },
  {
    key: "unemployment-rate",
    base: "URNS@KAU",
    freq: "M",
    title: "Unemployment Rate",
    higherIsBetter: false,
  },
];

/** Open Kauaʻi business status (weekly counts), in pie order. */
const STATUSES = [
  { key: "open", base: "BIZOPENNS@KAU", label: "Open" },
  { key: "limited", base: "BIZLIMNS@KAU", label: "Open, limited service" },
  { key: "reopening", base: "BIZREOPNS@KAU", label: "Reopening soon" },
  { key: "closed", base: "BIZCLOSEDNS@KAU", label: "Temporarily closed" },
  { key: "unconfirmed", base: "BIZUNCONFNS@KAU", label: "Status unconfirmed" },
] as const;

export type StatusKey = (typeof STATUSES)[number]["key"];

export interface RecoveryPoint {
  date: string;
  value: number;
  yearAgo: number | null;
  /** % change from a year earlier, or points for rate series. */
  yoy: number | null;
}

export interface RecoveryIndicator {
  key: string;
  /** Full udaman name, e.g. "UICCNS@KAU.W". */
  name: string;
  freq: RecoveryFreq;
  title: string;
  basis: string | null;
  units: string;
  decimals: number;
  /** Rate series: the change is in percentage points. */
  rate: boolean;
  higherIsBetter: boolean;
  source: string | null;
  sourceLink: string | null;
  /** The charted window; values, yearAgo and yoy are parallel to dates. */
  dates: string[];
  values: Values;
  yearAgo: Values;
  yoy: Values;
  latest: RecoveryPoint | null;
  /** The worst year-over-year reading since the storm. */
  worst: RecoveryPoint | null;
}

export interface BusinessStatus {
  /** Week ending (Saturday). */
  date: string;
  /** Weeks collected so far. */
  weeks: number;
  slices: { key: StatusKey; label: string; value: number }[];
  source: string | null;
  sourceLink: string | null;
}

export interface RecoveryData {
  /** Whole weeks since the storm, as of the request. */
  weeksSince: number;
  /** Weekly cards, in order; passengers has a weekly and a daily view. */
  passengers: { W: RecoveryIndicator | null; D: RecoveryIndicator | null };
  weekly: (RecoveryIndicator | null)[];
  monthly: (RecoveryIndicator | null)[];
  business: BusinessStatus | null;
}

function toIndicator(
  def: IndicatorDef,
  s: KauaiSeriesData | null,
): RecoveryIndicator | null {
  const obs = Object.keys(s?.lvl ?? {}).sort();
  if (!s || obs.length === 0) return null;
  const grid = createDateArray(obs[0], obs[obs.length - 1], def.freq).map(
    (d) => d.date,
  );
  const raw: Values = grid.map((d) => s.lvl[d] ?? null);
  const placed = raw.filter((v) => v !== null).length;
  // A weekly series that changes weekday would silently lose points here.
  if (placed !== obs.length)
    console.warn(
      `kauai recovery: ${s.name} has ${obs.length - placed} observations off the date grid`,
    );
  const lag = YEAR_LAG[def.freq];
  const values = def.smooth ? movingAverage(raw, def.smooth) : raw;
  const yearAgo = shift(values, lag);
  const yoy = change(values, lag, s.percent ? "diff" : "pct");

  const point = (i: number): RecoveryPoint | null =>
    i < 0 || values[i] === null
      ? null
      : {
          date: grid[i],
          value: values[i]!,
          yearAgo: yearAgo[i],
          yoy: yoy[i],
        };

  // monthly dates are period starts: September is dated before the storm
  const since = def.freq === "M" ? `${STORM.date.slice(0, 7)}-01` : STORM.date;
  let worst = -1;
  for (let i = 0; i < grid.length; i++) {
    const v = yoy[i];
    if (v === null || grid[i] < since) continue;
    if (worst < 0 || (def.higherIsBetter ? v < yoy[worst]! : v > yoy[worst]!))
      worst = i;
  }

  const from = Math.max(
    0,
    grid.findIndex((d) => d >= (WINDOW_START[def.freq] ?? "")),
  );
  return {
    key: def.key,
    name: s.name,
    freq: def.freq,
    title: def.title,
    basis: def.basis ?? null,
    units: s.unitsShort || s.units,
    decimals: s.decimals,
    rate: s.percent,
    higherIsBetter: def.higherIsBetter,
    source: s.source,
    sourceLink: s.sourceLink,
    dates: grid.slice(from),
    values: values.slice(from),
    yearAgo: yearAgo.slice(from),
    yoy: yoy.slice(from),
    latest: point(lastIndex(values)),
    worst: point(worst),
  };
}

function toBusiness(
  raw: Record<string, KauaiSeriesData | null>,
): BusinessStatus | null {
  const series = STATUSES.map((s) => raw[s.base]);
  if (series.some((s) => !s)) return null;
  // the latest week every status has a count for
  const common = Object.keys(series[0]!.lvl)
    .filter((d) => series.every((s) => d in s!.lvl))
    .sort();
  const date = common[common.length - 1];
  if (!date) return null;
  return {
    date,
    weeks: common.length,
    slices: STATUSES.map((s, i) => ({
      key: s.key,
      label: s.label,
      value: series[i]!.lvl[date],
    })),
    source: series[0]!.source,
    sourceLink: series[0]!.sourceLink,
  };
}

export async function loadRecoveryData(): Promise<RecoveryData> {
  const defs = [...WEEKLY, ...MONTHLY];
  const bases = (freq: RecoveryFreq) =>
    defs.filter((d) => d.freq === freq).map((d) => d.base);
  const [weekly, daily, monthly] = await Promise.all([
    fetchKauaiSeries([...bases("W"), ...STATUSES.map((s) => s.base)], "W"),
    fetchKauaiSeries(bases("D"), "D"),
    fetchKauaiSeries(bases("M"), "M"),
  ]);
  const byFreq = { W: weekly, D: daily, M: monthly };
  const build = (def: IndicatorDef) =>
    toIndicator(def, byFreq[def.freq][def.base] ?? null);
  const [passengersW, passengersD, ...claims] = WEEKLY.map(build);

  return {
    weeksSince: Math.floor(
      (Date.now() - Date.parse(STORM.date)) / (7 * 86_400_000),
    ),
    passengers: { W: passengersW, D: passengersD },
    weekly: claims,
    monthly: MONTHLY.map(build),
    business: toBusiness(weekly),
  };
}
