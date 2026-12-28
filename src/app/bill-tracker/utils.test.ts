import { describe, expect, test } from "bun:test";

import { calendarFor } from "@/core/bill-tracker/config";
import type { Bill } from "@/core/bill-tracker/types";

import {
  availableYears,
  DEFAULT_SORT,
  filterBills,
  lastPassedDeadline,
  nextSort,
  sortBills,
  statusRank,
} from "./utils";

function bill(
  billNumber: string,
  lastActionDate: string,
  extra: Partial<Bill> = {},
): Bill {
  return {
    billId:
      Number(billNumber.replace(/\D/g, "")) +
      (billNumber.startsWith("SB") ? 10000 : 0),
    billNumber,
    changeHash: "h",
    title: `Title ${billNumber}`,
    status: "Introduced",
    lastAction: "Referred to FIN.",
    lastActionDate,
    relevance: 50,
    state: "HI",
    url: "",
    textUrl: "",
    researchUrl: "",
    tracked: true,
    ...extra,
  };
}

const bills = [
  bill("HB10", "2026-03-01", { relevance: 90 }),
  bill("HB2", "2026-04-20"),
  bill("SB1", "2025-12-01", {
    lastAction: "Carried over to 2026 Regular Session.",
  }),
  bill("SB5", "2025-04-01"),
];

describe("filterBills", () => {
  const base = {
    year: 2026,
    includeCarriedOver: false,
    activeSince: null,
    text: "",
  };

  test("year filter, optionally with the prior year's carried-over bills", () => {
    expect(filterBills(bills, base).map((b) => b.billNumber)).toEqual([
      "HB10",
      "HB2",
    ]);
    expect(
      filterBills(bills, { ...base, includeCarriedOver: true }).map(
        (b) => b.billNumber,
      ),
    ).toEqual(["HB10", "HB2", "SB1"]);
    expect(filterBills(bills, { ...base, year: null })).toHaveLength(4);
  });

  test("active since a date, and free text", () => {
    expect(
      filterBills(bills, { ...base, activeSince: "2026-04-16" }).map(
        (b) => b.billNumber,
      ),
    ).toEqual(["HB2"]);
    expect(
      filterBills(bills, { ...base, year: null, text: "carried" }).map(
        (b) => b.billNumber,
      ),
    ).toEqual(["SB1"]);
  });
});

describe("sortBills", () => {
  const numbers = (s: Parameters<typeof sortBills>[1]) =>
    sortBills(bills, s).map((b) => b.billNumber);

  test("by date, number, relevance, both directions", () => {
    expect(numbers({ key: "date", dir: "desc" })).toEqual([
      "HB2",
      "HB10",
      "SB1",
      "SB5",
    ]);
    expect(numbers({ key: "date", dir: "asc" })).toEqual([
      "SB5",
      "SB1",
      "HB10",
      "HB2",
    ]);
    // Chamber, then numerically: HB2 before HB10
    expect(numbers({ key: "number", dir: "asc" })).toEqual([
      "HB2",
      "HB10",
      "SB1",
      "SB5",
    ]);
    expect(numbers({ key: "relevance", dir: "desc" })[0]).toBe("HB10");
  });

  test("by status follows progress; ties break on bill number", () => {
    const mixed = [
      bill("HB3", "2026-01-01", { status: "Chaptered" }),
      bill("HB1", "2026-01-01", { status: "Introduced" }),
      bill("HB2", "2026-01-01", { status: "Passed" }),
      bill("HB4", "2026-01-01", { status: "Introduced" }),
    ];
    expect(
      sortBills(mixed, { key: "status", dir: "desc" }).map((b) => b.billNumber),
    ).toEqual(["HB3", "HB2", "HB1", "HB4"]);
    expect(statusRank("Engrossed")).toBeLessThan(statusRank("Enrolled"));
    expect(statusRank(null)).toBe(-1);
  });

  test("by change: New, then Updated, then unchanged", () => {
    const marks: Record<string, "new" | "updated"> = {
      SB5: "new",
      HB10: "updated",
    };
    const byChange = (dir: "asc" | "desc") =>
      sortBills(bills, { key: "change", dir }, (b) => marks[b.billNumber]).map(
        (b) => b.billNumber,
      );
    expect(byChange("desc")).toEqual(["SB5", "HB10", "HB2", "SB1"]);
    expect(byChange("asc")).toEqual(["HB2", "SB1", "HB10", "SB5"]);
  });
});

test("nextSort: new column in its natural direction, same column flips", () => {
  expect(nextSort(DEFAULT_SORT, "number")).toEqual({
    key: "number",
    dir: "asc",
  });
  expect(nextSort(DEFAULT_SORT, "relevance")).toEqual({
    key: "relevance",
    dir: "desc",
  });
  expect(nextSort(DEFAULT_SORT, "date")).toEqual({ key: "date", dir: "asc" });
});

test("availableYears is newest first", () => {
  expect(availableYears(bills)).toEqual([2026, 2025]);
});

test("lastPassedDeadline", () => {
  const cal = calendarFor("2027-03-12");
  expect(lastPassedDeadline(cal, "2027-03-12")).toBe("2027-03-11");
  expect(lastPassedDeadline(cal, "2027-01-01")).toBeNull();
});
