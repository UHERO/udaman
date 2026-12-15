/**
 * Open Kauaʻi (openkauai.org): A3H's directory of which Kauaʻi businesses
 * are open, limited, reopening or closed. Weekly counts of listings.
 *
 *   Series.load_from_extract("openkauai", { status: "Open", category: "All", area: "All" })
 *
 * Downloader `openkauai` (strategy custom, config { searchDeploymentId,
 * mapDeploymentId }) stores the two Apps Script datasets, `search` and
 * `map` (fetch.ts); the `openkauai` extractor counts the listings of
 * every stored `search` vintage (parse.ts). Dimensions: status, category,
 * area, each with an "All" total; a blank category or area is "(none)".
 * Labels are the site's own after the framework's normalization
 * ("Open - Limited", "Līhu'e"). Weekly, dated by the ending Saturday: the
 * history starts with the first pull and grows by one week per pull.
 */

import type { SourceModule } from "../../types";
import { fetchOpenKauai } from "./fetch";
import { parseOpenKauai } from "./parse";

export const openkauaiSource: SourceModule = {
  key: "openkauai",
  description: "Open Kauaʻi business listings (weekly counts by status)",
  label: "Open Kauaʻi",
  nameDimensions: ["status", "category", "area"],
  sourceUrl: () => "https://www.openkauai.org/search",
  version: 1,
  frequency: "W",
  fetch: fetchOpenKauai,
  dimensions: () => ["status", "category", "area"],
  inputVintages: "all",
  parse: (inputs) => parseOpenKauai(inputs),
};
