import { describe, expect, test } from "bun:test";

import {
  change,
  movingAverage,
  plotIndices,
  shift,
  YEAR_LAG,
} from "./transforms";

describe("movingAverage", () => {
  test("averages a full trailing window", () => {
    expect(movingAverage([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
  });

  test("gaps are skipped, not counted as zero", () => {
    // window 4, needs ceil(2.8) = 3 values
    const out = movingAverage([4, null, 4, 4, 4], 4);
    expect(out[3]).toBe(4);
    expect(out[4]).toBe(4);
  });

  test("too few values in the window gives null", () => {
    expect(movingAverage([1, null, null, 1], 4)[3]).toBeNull();
  });

  test("no value on the day itself gives null", () => {
    expect(movingAverage([1, 1, 1, null], 3)[3]).toBeNull();
  });

  test("window 1 returns a copy", () => {
    const v = [1, null, 3];
    const out = movingAverage(v, 1);
    expect(out).toEqual(v);
    expect(out).not.toBe(v);
  });
});

describe("change", () => {
  test("percent change from lag periods earlier", () => {
    expect(change([100, 50, 110, 40], 2, "pct")).toEqual([null, null, 10, -20]);
  });

  test("difference for rate series", () => {
    expect(change([3, 3.5, 4.25], 1, "diff")).toEqual([null, 0.5, 0.75]);
  });

  test("missing base or zero base gives null", () => {
    expect(change([null, 0, 5, 5], 2, "pct")).toEqual([null, null, null, null]);
  });

  test("daily year-ago is the same weekday", () => {
    expect(YEAR_LAG.D % 7).toBe(0);
    expect(YEAR_LAG.W).toBe(52);
  });
});

test("shift moves values forward on the grid", () => {
  expect(shift([1, 2, 3, null], 2)).toEqual([null, null, 1, 2]);
});

describe("plotIndices", () => {
  test("every index for a small window", () => {
    expect(plotIndices([1, 2, 3, 4, 5], 1, 3, 10)).toEqual([1, 2, 3]);
  });

  test("keeps the ends and each bucket's extremes", () => {
    const v = Array.from({ length: 1000 }, (_, i) => (i === 500 ? 99 : 1));
    const idx = plotIndices(v, 0, 999, 100);
    expect(idx[0]).toBe(0);
    expect(idx[idx.length - 1]).toBe(999);
    expect(idx).toContain(500);
    expect(idx.length).toBeLessThanOrEqual(102);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });
});
