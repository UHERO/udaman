import { describe, expect, test } from "bun:test";

import {
  buildQueryString,
  calendarFor,
  DEFAULT_QUERY,
  hasCarryover,
  nextDeadline,
  SESSION_CALENDARS,
  sessionPhase,
  statusLabel,
} from "./config";

describe("buildQueryString", () => {
  test("default query matches what UHU searched", () => {
    expect(DEFAULT_QUERY).toBe(
      `"UHERO" OR "economic research organization" OR "task force" OR "working group" OR "University of Hawaii" OR "Maui Wildfire Exposure Study" OR "Lahaina wildfire"`,
    );
  });

  test("+/- terms take a prefix and no operator before them", () => {
    expect(
      buildQueryString([
        { value: "UHERO", mode: "optional", operator: "AND" },
        { value: "tax", mode: "optional", operator: "OR" },
        { value: "task force", mode: "required" },
        { value: "fireworks", mode: "excluded" },
      ]),
    ).toBe(`"UHERO" AND "tax" +"task force" -"fireworks"`);
  });

  test("drops blank terms and stray quotes", () => {
    expect(
      buildQueryString([
        { value: "  ", mode: "optional" },
        { value: 'say "hi"', mode: "optional" },
      ]),
    ).toBe(`"say hi"`);
  });
});

describe("statusLabel", () => {
  test("maps LegiScan codes and defaults unknowns to pre-filed", () => {
    expect(statusLabel(1)).toBe("Introduced");
    expect(statusLabel("4")).toBe("Passed");
    expect(statusLabel(undefined)).toBe("Pre-filed/pre-introduction");
    expect(statusLabel(99)).toBe("Pre-filed/pre-introduction");
  });
});

describe("session calendar", () => {
  test("every calendar's deadlines are dated in its year, in order", () => {
    for (const cal of SESSION_CALENDARS) {
      const dates = Object.keys(cal.deadlines);
      expect(dates.length).toBeGreaterThan(0);
      expect([...dates].sort()).toEqual(dates);
      for (const d of dates) expect(d.startsWith(`${cal.year}-`)).toBe(true);
    }
  });

  test("the 2027 session is ready: opening day through sine die", () => {
    const cal = calendarFor("2027-02-01");
    expect(cal?.year).toBe(2027);
    expect(cal?.deadlines["2027-01-20"]).toBe("Opening Day");
    expect(cal?.deadlines["2027-05-07"]).toBe("Sine Die");
  });

  test("after sine die, the page already shows the coming session", () => {
    expect(calendarFor("2026-05-08")?.year).toBe(2026);
    expect(calendarFor("2026-05-09")?.year).toBe(2027);
    expect(calendarFor("2026-12-24")?.year).toBe(2027);
    expect(calendarFor("2025-06-01")?.year).toBe(2026);
    // Past the last known session it stays on that one
    expect(calendarFor("2027-12-01")?.year).toBe(2027);
  });

  test("next deadline and phase", () => {
    const cal = calendarFor("2027-01-01");
    expect(sessionPhase(cal, "2027-01-01")).toBe("before");
    expect(nextDeadline(cal, "2027-01-01")).toBe("2027-01-20");
    expect(sessionPhase(cal, "2027-03-11")).toBe("in-session");
    expect(nextDeadline(cal, "2027-03-11")).toBe("2027-03-11");
    expect(sessionPhase(cal, "2027-06-01")).toBe("after");
    expect(nextDeadline(cal, "2027-06-01")).toBeNull();
  });

  test("bills carry over only into even years", () => {
    expect(hasCarryover(2026)).toBe(true);
    expect(hasCarryover(2027)).toBe(false);
  });
});
