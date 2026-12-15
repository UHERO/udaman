/**
 * Hawaiʻi High Frequency Economic Data: category definitions.
 *
 * Successor to `dashboardData` in tmp/hifreq (app.module.ts), plus the
 * additions in docs/2026-11-27-hifreq-dashboard-plan.md. Series names are
 * udaman bases without geo or frequency ("VAPNS" → VAPNS@HI.D); units,
 * decimals and sources come from the API.
 */
import type { FreqCode } from "@/app/data/[universe]/lib/types";

export const GEO_LABEL: Record<string, string> = {
  HI: "State of Hawaiʻi",
  HAW: "Hawaiʻi County",
  HON: "Honolulu County",
  KAU: "Kauaʻi County",
  MAU: "Maui County",
  US: "United States",
};

const COUNTIES = ["HI", "HAW", "HON", "KAU", "MAU"];

export const FREQ_LABEL: Partial<Record<FreqCode, string>> = {
  D: "Daily",
  W: "Weekly",
  M: "Monthly",
};

/** "pct": % change from a year ago; "diff": change in the series' own units. */
export type ChangeKind = "pct" | "diff";

export interface Measure {
  id: string;
  label: string;
  /** Not-seasonally-adjusted bases; one chart each. */
  series: string[];
  /** Seasonally adjusted twins of `series`, where udaman has them. */
  sa?: { series: string[]; freqs: FreqCode[] };
  /** Overrides the category's geos / freqs. */
  geos?: string[];
  freqs?: FreqCode[];
  /** Default: "diff" for rate series (API `percent`), else "pct". */
  change?: ChangeKind;
}

export interface Smoothing {
  id: string;
  label: string;
  /** Trailing window in periods; 1 = raw values. */
  window: number;
}

export const SMOOTHING: Partial<Record<FreqCode, Smoothing[]>> = {
  D: [
    { id: "raw", label: "Daily", window: 1 },
    { id: "7", label: "7-day avg", window: 7 },
    { id: "30", label: "30-day avg", window: 30 },
    { id: "90", label: "90-day avg", window: 90 },
  ],
  W: [
    { id: "raw", label: "Weekly", window: 1 },
    { id: "4", label: "4-week avg", window: 4 },
  ],
  M: [
    { id: "raw", label: "Monthly", window: 1 },
    { id: "3", label: "3-month avg", window: 3 },
  ],
};

export interface Category {
  slug: string;
  title: string;
  /** One line under the title and on the overview card. */
  summary: string;
  description?: string;
  link?: { href: string; text: string };
  freqs: FreqCode[];
  geos: string[];
  measures: Measure[];
  /** Label for the measure picker. */
  measureLabel?: string;
  /** Default smoothing per frequency (an id from SMOOTHING). */
  smoothing?: Partial<Record<FreqCode, string>>;
  /** Plot the level as a filled area instead of a line. */
  area?: boolean;
  /** Offer the "same period a year ago" overlay. */
  yearAgo?: boolean;
  /** No longer updated: shown in the Archived section with this note. */
  archived?: string;
  /** Old `?cat=` values (category name without spaces) that land here. */
  legacy?: string[];
}

export const CATEGORIES: Category[] = [
  {
    slug: "passengers",
    title: "Passenger Count",
    summary: "Air passengers arriving in Hawaiʻi, by origin.",
    freqs: ["D", "W"],
    geos: ["HI"],
    measureLabel: "Passenger origin",
    measures: [
      {
        id: "total",
        label: "Total",
        series: ["VAPNS"],
        sa: { series: ["VAP"], freqs: ["D", "W"] },
      },
      {
        id: "domestic",
        label: "Domestic",
        series: ["VAPDMNS"],
        sa: { series: ["VAPDM"], freqs: ["D", "W"] },
        geos: COUNTIES,
      },
      {
        id: "international",
        label: "International",
        series: ["VAPITNS"],
        sa: { series: ["VAPIT"], freqs: ["D"] },
      },
      {
        id: "japan",
        label: "International: Japan",
        series: ["VAPITJPNS"],
        sa: { series: ["VAPITJP"], freqs: ["D", "W"] },
      },
      {
        id: "other-intl",
        label: "International: other",
        series: ["VAPITOTNS"],
        sa: { series: ["VAPITOT"], freqs: ["D"] },
        freqs: ["D"],
      },
    ],
    smoothing: { D: "7" },
    yearAgo: true,
    legacy: ["PassengerCount"],
  },
  {
    slug: "unemployment-claims",
    title: "Unemployment Claims",
    summary: "Regular unemployment insurance claims filed each week.",
    freqs: ["W"],
    geos: COUNTIES,
    measureLabel: "Claims",
    measures: [
      { id: "initial", label: "Initial claims", series: ["UIICNS"] },
      { id: "continuing", label: "Continuing claims", series: ["UICCNS"] },
    ],
    smoothing: { W: "raw" },
    yearAgo: true,
    legacy: ["UnemploymentClaims"],
  },
  {
    slug: "bankruptcies",
    title: "Bankruptcies",
    summary: "Bankruptcy filings in the District of Hawaiʻi.",
    description:
      "Bankruptcies are filed under particular Chapters. These data are total bankruptcies filed across all Chapters. Moving averages cover the trailing period.",
    freqs: ["D", "W"],
    geos: ["HI"],
    measures: [{ id: "total", label: "Total", series: ["BNKRUPTTL"] }],
    smoothing: { D: "90", W: "4" },
    legacy: ["Bankruptcies"],
  },
  {
    slug: "job-postings",
    title: "Job Postings",
    summary: "Online job postings in Hawaiʻi, as an index.",
    description:
      "Job postings from Burning Glass Technologies, published by Opportunity Insights' Economic Tracker.",
    link: {
      href: "https://www.tracktherecovery.org/",
      text: "About the Economic Tracker",
    },
    freqs: ["W"],
    geos: ["HI"],
    measures: [{ id: "total", label: "Total", series: ["BURNPOSTSNS"] }],
    smoothing: { W: "raw" },
    yearAgo: true,
  },
  {
    slug: "mortgages",
    title: "Mortgage Payments",
    summary: "Share of Hawaiʻi mortgages that are not current.",
    description: "Data is gathered by the analytics firm Black Knight Inc.",
    freqs: ["M"],
    geos: ["HI"],
    measures: [
      { id: "noncurrent", label: "Non-current share", series: ["NONCURR"] },
    ],
    legacy: ["MortgagePayments"],
  },
  {
    slug: "markets",
    title: "Markets & Rates",
    summary: "Oil prices, interest rates and financial conditions (U.S.).",
    freqs: ["W"],
    geos: ["US"],
    measureLabel: "Indicator",
    measures: [
      { id: "wti", label: "Oil price (WTI)", series: ["POIL"] },
      { id: "brent", label: "Oil price (Brent)", series: ["BRENT"] },
      { id: "mortgage", label: "30-year mortgage rate", series: ["RMORT"] },
      { id: "treasury", label: "10-year Treasury", series: ["RILGFCY10"] },
      { id: "vix", label: "Volatility (VIX)", series: ["VIX"] },
      {
        id: "nfci",
        label: "Financial conditions (ANFCI)",
        series: ["ANFCI"],
        change: "diff",
      },
    ],
    smoothing: { W: "raw" },
  },
  {
    slug: "covid-cases",
    title: "COVID-19 Cases",
    summary: "New and cumulative COVID-19 cases.",
    freqs: ["D", "W"],
    geos: [...COUNTIES, "US"],
    measureLabel: "Cases",
    measures: [
      { id: "new", label: "New cases", series: ["NEWCOVCASESNS"] },
      { id: "cumulative", label: "Cumulative cases", series: ["COVCASESNS"] },
    ],
    smoothing: { D: "7" },
    archived: "No longer updated. Daily case counts end December 31, 2022.",
    legacy: ["COVID-19Cases"],
  },
  {
    slug: "covid-vaccinations",
    title: "COVID-19 Vaccinations",
    summary: "COVID-19 vaccine doses administered in Hawaiʻi per day.",
    freqs: ["D"],
    geos: ["HI"],
    measures: [{ id: "doses", label: "Doses per day", series: ["CV_DOS_D"] }],
    smoothing: { D: "7" },
    archived: "No longer updated. Vaccination data end December 2, 2021.",
    legacy: ["COVID-19Vaccinations"],
  },
];

export const LIVE = CATEGORIES.filter((c) => !c.archived);
export const ARCHIVED = CATEGORIES.filter((c) => c.archived);

export const getCategory = (slug: string) =>
  CATEGORIES.find((c) => c.slug === slug);

export const categoryForLegacy = (cat: string) =>
  CATEGORIES.find((c) => c.legacy?.includes(cat));

export interface Selection {
  freq: FreqCode;
  geo: string;
  measure: Measure;
  /** Seasonally adjusted (only when the measure has SA at this freq). */
  sa: boolean;
}

export const measureFreqs = (c: Category, m: Measure) => m.freqs ?? c.freqs;
export const measureGeos = (c: Category, m: Measure) => m.geos ?? c.geos;
export const hasSa = (m: Measure, freq: FreqCode) =>
  !!m.sa?.freqs.includes(freq);

/** URL params → a valid selection; anything unknown falls back to the first option. */
export function resolveSelection(
  c: Category,
  params: { m?: string; geo?: string; freq?: string; adj?: string },
): Selection {
  const measure = c.measures.find((m) => m.id === params.m) ?? c.measures[0];
  const freqs = measureFreqs(c, measure);
  const freq = freqs.find((f) => f === params.freq?.toUpperCase()) ?? freqs[0];
  const geos = measureGeos(c, measure);
  const geo = geos.find((g) => g === params.geo?.toUpperCase()) ?? geos[0];
  return {
    freq,
    geo,
    measure,
    sa: params.adj === "sa" && hasSa(measure, freq),
  };
}

/** Selection → query string, omitting defaults. */
export function selectionQuery(c: Category, s: Selection): string {
  const q = new URLSearchParams();
  const freqs = measureFreqs(c, s.measure);
  const geos = measureGeos(c, s.measure);
  if (s.measure !== c.measures[0]) q.set("m", s.measure.id);
  if (s.geo !== geos[0]) q.set("geo", s.geo.toLowerCase());
  if (s.freq !== freqs[0]) q.set("freq", s.freq.toLowerCase());
  if (s.sa) q.set("adj", "sa");
  const str = q.toString();
  return str ? `?${str}` : "";
}

/** Bases (with geo) the selection charts, e.g. ["VAPNS@HI"]. */
export function selectionBases(s: Selection): string[] {
  const list = s.sa ? s.measure.sa!.series : s.measure.series;
  return list.map((b) => `${b}@${s.geo}`);
}

export function defaultSmoothing(c: Category, freq: FreqCode): Smoothing {
  const opts = SMOOTHING[freq] ?? [{ id: "raw", label: "", window: 1 }];
  return opts.find((o) => o.id === c.smoothing?.[freq]) ?? opts[0];
}
