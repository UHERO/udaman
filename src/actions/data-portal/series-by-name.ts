"use server";

/***************************************************************************************
 *  Series fetched by udaman name from the REST API, for the custom dashboards under
 *  /data (kauai, high-frequency). `GET /series?name=&u=uhero&expand=raw`.
 *
 *  `restricted: true` uses the unrestricted API (`/v1.u`), which also serves series
 *  hidden from the public `/v1`. Base URL is REST_API_V1U_URL, else
 *  REST_API_V1_URL + ".u" (https://api.uhero.hawaii.edu/v1 → …/v1.u).
 *
 *  An unknown name comes back as `{series: {id: 0}}`, returned as null so a dashboard
 *  can show "not available" for it instead of failing.
 ***************************************************************************************/
import type { FreqCode } from "@/app/data/[universe]/lib/types";

import { fetchFromRestApi } from "./cpi-rpp";

const V1_URL = process.env.REST_API_V1_URL ?? "";
const V1U_URL = process.env.REST_API_V1U_URL ?? (V1_URL ? `${V1_URL}.u` : "");

interface ApiTransformation {
  transformation: string;
  dates?: string[];
  values?: string[];
}

interface ApiSeriesResponse {
  series: {
    id: number;
    name: string;
    title?: string;
    unitsLabel: string;
    unitsLabelShort: string;
    decimals?: number;
    percent?: boolean;
    sourceDescription?: string;
    sourceLink?: string;
  };
  observations?: {
    observationStart: string;
    observationEnd: string;
    transformationResults?: ApiTransformation[];
  };
}

/** One series at one frequency, observations keyed by period start date. */
export interface NamedSeriesData {
  /** Full udaman name, e.g. "E_NF@KAU.Q". */
  name: string;
  title: string;
  units: string;
  unitsShort: string;
  decimals: number;
  /** Rate series: pc1/ytd are changes in points, not % changes. */
  percent: boolean;
  source: string | null;
  sourceLink: string | null;
  /** "YYYY-MM-DD" → value, per transformation. */
  lvl: Record<string, number>;
  pc1: Record<string, number>;
  ytd: Record<string, number>;
}

function toMap(t: ApiTransformation | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!t?.dates || !t.values) return out;
  t.dates.forEach((d, i) => {
    const v = +t.values![i];
    if (t.values![i] !== "" && Number.isFinite(v)) out[d.slice(0, 10)] = v;
  });
  return out;
}

async function fetchOne(
  name: string,
  baseUrl: string,
): Promise<NamedSeriesData | null> {
  const res = await fetchFromRestApi<ApiSeriesResponse>({
    baseUrl,
    resource: "series",
    params: { u: "uhero", name, expand: "raw" },
  });
  const s = res?.series;
  if (!s?.id) return null;
  const results = res.observations?.transformationResults ?? [];
  const pick = (k: string) => results.find((t) => t.transformation === k);
  return {
    name: s.name,
    title: s.title ?? s.name,
    units: s.unitsLabel ?? "",
    unitsShort: s.unitsLabelShort ?? "",
    decimals: s.decimals ?? 1,
    percent: !!s.percent,
    source: s.sourceDescription || null,
    sourceLink: s.sourceLink || null,
    lvl: toMap(pick("lvl")),
    pc1: toMap(pick("pc1")),
    ytd: toMap(pick("ytd")),
  };
}

/**
 * Fetch `bases` (names without the frequency suffix, e.g. "E_NF@KAU") at `freq`, in
 * parallel. Missing series and failed requests map to null; a failure is logged, not
 * thrown, so one bad series doesn't blank the page.
 */
export async function fetchSeriesByName(
  bases: string[],
  freq: FreqCode,
  opts: { restricted?: boolean; label?: string } = {},
): Promise<Record<string, NamedSeriesData | null>> {
  const baseUrl = opts.restricted ? V1U_URL : V1_URL;
  const entries = await Promise.all(
    [...new Set(bases)].map(async (base) => {
      try {
        return [base, await fetchOne(`${base}.${freq}`, baseUrl)] as const;
      } catch (e) {
        console.error(
          `${opts.label ?? "dashboard"}: fetch failed for ${base}.${freq}`,
          e,
        );
        return [base, null] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}
