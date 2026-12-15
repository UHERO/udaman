import { describe, expect, test } from "bun:test";

import {
  categoryForLegacy,
  getCategory,
  resolveSelection,
  selectionBases,
  selectionQuery,
} from "./categories";

const passengers = getCategory("passengers")!;

describe("resolveSelection", () => {
  test("defaults to the first measure, geo and frequency", () => {
    const s = resolveSelection(passengers, {});
    expect(s.measure.id).toBe("total");
    expect(s.geo).toBe("HI");
    expect(s.freq).toBe("D");
    expect(s.sa).toBe(false);
    expect(selectionQuery(passengers, s)).toBe("");
  });

  test("county only where the measure has counties", () => {
    expect(
      resolveSelection(passengers, { m: "domestic", geo: "mau" }).geo,
    ).toBe("MAU");
    expect(resolveSelection(passengers, { m: "total", geo: "mau" }).geo).toBe(
      "HI",
    );
  });

  test("SA only at frequencies that have it", () => {
    const d = resolveSelection(passengers, { m: "international", adj: "sa" });
    expect(selectionBases(d)).toEqual(["VAPIT@HI"]);
    const w = resolveSelection(passengers, {
      m: "international",
      freq: "w",
      adj: "sa",
    });
    expect(w.sa).toBe(false);
    expect(selectionBases(w)).toEqual(["VAPITNS@HI"]);
  });

  test("a measure's own frequencies win", () => {
    expect(
      resolveSelection(passengers, { m: "other-intl", freq: "w" }).freq,
    ).toBe("D");
  });

  test("query round-trips", () => {
    const s = resolveSelection(passengers, {
      m: "domestic",
      geo: "hon",
      freq: "w",
      adj: "sa",
    });
    const q = selectionQuery(passengers, s);
    expect(q).toBe("?m=domestic&geo=hon&freq=w&adj=sa");
    const back = resolveSelection(
      passengers,
      Object.fromEntries(new URLSearchParams(q)),
    );
    expect(selectionBases(back)).toEqual(["VAPDM@HON"]);
  });
});

test("old ?cat= names map to slugs", () => {
  expect(categoryForLegacy("PassengerCount")?.slug).toBe("passengers");
  expect(categoryForLegacy("COVID-19Cases")?.slug).toBe("covid-cases");
  expect(categoryForLegacy("OpenTableRestaurantActivity")).toBeUndefined();
});
