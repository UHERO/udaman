/**
 * Pure series math on a regular date grid (one slot per period, null = no
 * observation). Fixes from the Angular version (tmp/hifreq helper.service):
 * gaps no longer count as zero in moving averages, and the year-ago value is
 * a fixed grid offset, so the lagged line can't drift onto the wrong day.
 */
import type { FreqCode } from "@/app/data/[universe]/lib/types";

import type { ChangeKind } from "./categories";

export type Values = (number | null)[];

/**
 * Periods back to "the same period a year ago". Daily uses 364 days so a
 * Friday is compared with a Friday; passenger counts have a strong weekly cycle.
 */
export const YEAR_LAG: Record<FreqCode, number> = {
  D: 364,
  W: 52,
  M: 12,
  Q: 4,
  S: 2,
  A: 1,
};

/** Share of a window that must be present for its average to be shown. */
export const MIN_WINDOW_COVERAGE = 0.7;

/** Trailing moving average over non-null values; null when coverage is too thin. */
export function movingAverage(values: Values, window: number): Values {
  if (window <= 1) return values.slice();
  const need = Math.ceil(window * MIN_WINDOW_COVERAGE);
  const out: Values = new Array(values.length).fill(null);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null) {
      sum += v;
      count++;
    }
    const drop = i - window;
    if (drop >= 0 && values[drop] !== null) {
      sum -= values[drop]!;
      count--;
    }
    if (i >= window - 1 && count >= need && values[i] !== null)
      out[i] = sum / count;
  }
  return out;
}

/** values shifted forward by `lag` slots: out[i] = values[i - lag]. */
export function shift(values: Values, lag: number): Values {
  return values.map((_, i) => (i - lag >= 0 ? values[i - lag] : null));
}

/** Change from `lag` periods earlier: % change, or difference in units. */
export function change(values: Values, lag: number, kind: ChangeKind): Values {
  return values.map((v, i) => {
    const p = i - lag >= 0 ? values[i - lag] : null;
    if (v === null || p === null) return null;
    if (kind === "diff") return v - p;
    return p === 0 ? null : ((v - p) / Math.abs(p)) * 100;
  });
}

export function lastIndex(values: Values): number {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return i;
  return -1;
}

export function firstIndex(values: Values): number {
  return values.findIndex((v) => v !== null);
}

/**
 * Indices to plot for [lo, hi] when it holds more than `max` points: the
 * min and max of each bucket (in order), plus both ends, so spikes survive.
 * Every index when the window is small enough.
 */
export function plotIndices(
  values: Values,
  lo: number,
  hi: number,
  max: number,
): number[] {
  const n = hi - lo + 1;
  if (n <= 0) return [];
  if (n <= max) return Array.from({ length: n }, (_, k) => lo + k);
  const buckets = Math.max(1, Math.floor(max / 2));
  const size = n / buckets;
  const out = new Set<number>([lo]);
  for (let b = 0; b < buckets; b++) {
    const a = lo + Math.floor(b * size);
    const z = Math.min(hi, lo + Math.floor((b + 1) * size) - 1);
    let minI = -1;
    let maxI = -1;
    for (let i = a; i <= z; i++) {
      const v = values[i];
      if (v === null) continue;
      if (minI < 0 || v < values[minI]!) minI = i;
      if (maxI < 0 || v > values[maxI]!) maxI = i;
    }
    if (minI < 0) {
      // keep one null so the line breaks across an empty bucket
      out.add(a);
      continue;
    }
    out.add(Math.min(minI, maxI));
    out.add(Math.max(minI, maxI));
  }
  out.add(hi);
  return [...out].sort((x, y) => x - y);
}
