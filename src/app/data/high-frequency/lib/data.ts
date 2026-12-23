import "server-only";

import { fetchSeriesByName } from "@/actions/data-portal/series-by-name";
import type { NamedSeriesData } from "@/actions/data-portal/series-by-name";
import { createDateArray } from "@/app/data/[universe]/lib/dates";
import type { FreqCode } from "@/app/data/[universe]/lib/types";

import {
  defaultSmoothing,
  LIVE,
  resolveSelection,
  selectionBases,
} from "./categories";
import type { Category, ChangeKind, Selection } from "./categories";
import {
  change,
  lastIndex,
  movingAverage,
  plotIndices,
  YEAR_LAG,
} from "./transforms";
import type { Values } from "./transforms";

export interface HfSeries {
  /** Full udaman name, e.g. "VAPNS@HI.D". */
  name: string;
  title: string;
  units: string;
  unitsShort: string;
  decimals: number;
  change: ChangeKind;
  source: string | null;
  sourceLink: string | null;
  /** Aligned to HfData.dates. */
  values: Values;
}

export interface HfData {
  freq: FreqCode;
  /** Every period from the earliest to the latest observation, ISO dates. */
  dates: string[];
  /** Parallel to selectionBases(selection); null = not available. */
  series: (HfSeries | null)[];
}

function toHfSeries(
  s: NamedSeriesData,
  dates: string[],
  kind: ChangeKind | undefined,
): HfSeries {
  const values = dates.map((d) => s.lvl[d] ?? null);
  const placed = values.filter((v) => v !== null).length;
  const total = Object.keys(s.lvl).length;
  // A weekly series that changes weekday would silently lose points off the 7-day grid.
  if (placed !== total)
    console.warn(
      `high-frequency dashboard: ${s.name} has ${total - placed} observations off the date grid`,
    );
  return {
    name: s.name,
    title: s.title,
    units: s.units,
    unitsShort: s.unitsShort,
    decimals: s.decimals,
    change: kind ?? (s.percent ? "diff" : "pct"),
    source: s.source,
    sourceLink: s.sourceLink,
    values,
  };
}

function gridFor(raw: (NamedSeriesData | null)[], freq: FreqCode): string[] {
  let start = "";
  let end = "";
  for (const s of raw)
    for (const d of Object.keys(s?.lvl ?? {})) {
      if (!start || d < start) start = d;
      if (!end || d > end) end = d;
    }
  return start ? createDateArray(start, end, freq).map((d) => d.date) : [];
}

export async function loadSelection(sel: Selection): Promise<HfData> {
  const bases = selectionBases(sel);
  const fetched = await fetchSeriesByName(bases, sel.freq, {
    label: "high-frequency dashboard",
  });
  const raw = bases.map((b) => fetched[b] ?? null);
  const dates = gridFor(raw, sel.freq);
  return {
    freq: sel.freq,
    dates,
    series: raw.map((s) =>
      s && Object.keys(s.lvl).length
        ? toHfSeries(s, dates, sel.measure.change)
        : null,
    ),
  };
}

export interface OverviewCard {
  slug: string;
  title: string;
  summary: string;
  label: string;
  geo: string;
  freq: FreqCode;
  smoothing: string;
  units: string;
  decimals: number;
  change: ChangeKind;
  lastDate: string;
  last: number;
  yoy: number | null;
  /** About a year of the smoothed series, thinned for the sparkline. */
  spark: Values;
}

const SPARK_POINTS = 120;

async function overviewCard(c: Category): Promise<OverviewCard | null> {
  const sel = resolveSelection(c, {});
  const data = await loadSelection(sel);
  const s = data.series[0];
  if (!s) return null;
  const smooth = defaultSmoothing(c, sel.freq);
  const values = movingAverage(s.values, smooth.window);
  const i = lastIndex(values);
  if (i < 0) return null;
  const lag = YEAR_LAG[sel.freq];
  const lo = Math.max(0, i - lag);
  return {
    slug: c.slug,
    title: c.title,
    summary: c.summary,
    label: sel.measure.label,
    geo: sel.geo,
    freq: sel.freq,
    smoothing: smooth.window > 1 ? smooth.label : "",
    units: s.unitsShort || s.units,
    decimals: s.decimals,
    change: s.change,
    lastDate: data.dates[i],
    last: values[i]!,
    yoy: change(values, lag, s.change)[i],
    spark: plotIndices(values, lo, i, SPARK_POINTS).map((k) => values[k]),
  };
}

export async function loadOverview(): Promise<
  { category: Category; card: OverviewCard | null }[]
> {
  return Promise.all(
    LIVE.map(async (category) => ({
      category,
      card: await overviewCard(category).catch((e) => {
        console.error(`high-frequency overview: ${category.slug}`, e);
        return null;
      }),
    })),
  );
}
