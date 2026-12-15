/**
 * Acquire the Open Kauaʻi listings (openkauai.org, run by A3H). The site
 * is a Google Site whose Search and Map pages embed two Apps Script web
 * apps; each returns its whole dataset from one POST. Two artifacts:
 *
 *   search  getBootstrapData: every listing field (what parse reads)
 *   map     getMapData: coordinates, matchedAddress, needsReview (kept
 *           for the record; no series reads it, so a failure is a warning)
 *
 * Config: { searchDeploymentId, mapDeploymentId }. The calls are
 * undocumented and the ids can change; the current ones are in the
 * script.google.com/macros/s/<ID>/exec URLs in the HTML of /search and
 * /map.
 *
 * Only the two read functions below are ever called, and they are fixed
 * here rather than configurable: the Search app also exposes functions
 * that change live data (submitBusiness, approveSelectedSubmission, …).
 *
 * Stored bodies are the decoded payload with `generatedAt` left out and
 * object keys sorted: Apps Script stamps and reorders every response, so
 * the bytes as sent would make every fetch a new vintage.
 */

import type { FetchContext } from "../../types";

const READ_FUNCTIONS = {
  search: "getBootstrapData",
  map: "getMapData",
} as const;
type App = keyof typeof READ_FUNCTIONS;

/** Fields parse needs on every listing. */
export const LISTING_FIELDS = ["id", "name", "status", "category", "area"];

const callbackUrl = (deploymentId: string) =>
  `https://script.google.com/macros/s/${encodeURIComponent(deploymentId)}/callback?nocache_id=1`;

/**
 * The payload of an Apps Script callback response: the body starts with
 * )]}' and the payload is a JSON string inside an "op.exec" entry.
 */
export function decodeCallback(text: string): unknown {
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("[")) continue;
    let entries: unknown;
    try {
      entries = JSON.parse(line);
    } catch {
      continue;
    }
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (
        Array.isArray(entry) &&
        entry[0] === "op.exec" &&
        Array.isArray(entry[1]) &&
        typeof entry[1][1] === "string"
      ) {
        return JSON.parse(entry[1][1]);
      }
    }
  }
  throw new Error("no op.exec payload in the response");
}

/** JSON with object keys sorted at every level (arrays keep their order). */
export function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(o)
          .sort()
          .map((k) => [k, sort(o[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(sort(value));
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Throws unless `payload[list]` is a non-empty array of objects with `fields`. */
function assertRecords(
  payload: unknown,
  list: string,
  fields: readonly string[],
): number {
  const records = isObject(payload) ? payload[list] : undefined;
  if (!Array.isArray(records)) throw new Error(`the response has no ${list}`);
  if (records.length === 0) throw new Error(`${list} is empty`);
  for (const [i, r] of records.entries()) {
    const missing = fields.filter((f) => !isObject(r) || !(f in r));
    if (missing.length) {
      throw new Error(`${list}[${i}] has no ${missing.join(", ")}`);
    }
  }
  return records.length;
}

async function fetchApp(
  ctx: FetchContext,
  app: App,
  deploymentId: string,
): Promise<void> {
  const fn = READ_FUNCTIONS[app];
  const res = await ctx.get(callbackUrl(deploymentId), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      "X-Same-Domain": "1",
    },
    body: new URLSearchParams({
      request: JSON.stringify([fn, "[]", null, [0], null, null, true, 0]),
    }).toString(),
  });
  const payload = decodeCallback(await res.text());
  const count =
    app === "search"
      ? assertRecords(payload, "listings", LISTING_FIELDS)
      : assertRecords(payload, "businesses", ["id"]);
  const { generatedAt, ...body } = payload as Record<string, unknown>;
  await ctx.store(app, new TextEncoder().encode(canonicalJson(body)), {
    contentType: "application/json",
    originalName: `${app}.json`,
    metadata: { function: fn, generatedAt: generatedAt ?? null, count },
  });
  ctx.log(`${app}: ${count} records`);
}

export async function fetchOpenKauai(ctx: FetchContext): Promise<void> {
  const id = (key: string) => String(ctx.downloader.config[key] ?? "").trim();
  const searchId = id("searchDeploymentId");
  const mapId = id("mapDeploymentId");
  if (!searchId) throw new Error("config.searchDeploymentId is not set");

  // A bad search response throws before anything is stored: the run fails
  // and the last good vintage (and extract) stay in use.
  try {
    await fetchApp(ctx, "search", searchId);
  } catch (e) {
    throw new Error(
      `search (${READ_FUNCTIONS.search}): ${e instanceof Error ? e.message : String(e)} - if the deployment id changed, the new one is in the script.google.com/macros/s/<ID>/exec URL in the HTML of https://www.openkauai.org/search`,
    );
  }

  if (!mapId) {
    ctx.warn("config.mapDeploymentId is not set; map not fetched");
    return;
  }
  try {
    await fetchApp(ctx, "map", mapId);
  } catch (e) {
    ctx.warn(
      `map (${READ_FUNCTIONS.map}) not stored: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}
