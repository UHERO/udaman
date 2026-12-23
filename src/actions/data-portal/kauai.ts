"use server";

/***************************************************************************************
 *  Kauaʻi Economic Dashboard (/data/kauai) — REST API access.
 *
 *  Series are fetched by name from the UNRESTRICTED API (`/v1.u`): seven of
 *  the dashboard's series (YPC_R, YL_NF_R, KPPRVRSD_R, E_TTU, E_PBS, E_EDHC,
 *  RNS) are restricted and absent from the public `/v1`.
 ***************************************************************************************/
import type { FreqCode } from "@/app/data/[universe]/lib/types";

import { fetchSeriesByName } from "./series-by-name";
import type { NamedSeriesData } from "./series-by-name";

export type KauaiSeriesData = NamedSeriesData;

export async function fetchKauaiSeries(
  bases: string[],
  freq: FreqCode,
): Promise<Record<string, KauaiSeriesData | null>> {
  return fetchSeriesByName(bases, freq, {
    restricted: true,
    label: "kauai dashboard",
  });
}
