/**
 * Creates the Open Kauaʻi business status measurements in the UHERO
 * universe: one measurement per status, each with a weekly, monthly and
 * quarterly series for Kauaʻi County. Loaded from the `openkauai` ingest
 * source (src/core/ingest/sources/openkauai), all categories and areas:
 *
 *   Series.load_from_extract("openkauai", { status: "Open", category: "All", area: "All" })
 *
 * The counts are levels at a point in time, so .M and .Q average the
 * weekly series. `aggregate` keeps only periods whose every day is covered
 * by a pulled week: they stay empty until the first full month / quarter.
 *
 * Creates, when missing: the A3H source, the "Number of Businesses" unit,
 * and a data list of the five measurements with its category (Employment,
 * next to Business Formation Statistics; default Kauaʻi, weekly). The
 * category starts hidden: unhide it to show it on the data portal. The
 * /data/kauai dashboard reads series by name and needs neither.
 * Existing rows are kept; a missing loader or link is added.
 *
 * Usage:
 *   bun run scripts/create-openkauai-series.ts --dry-run
 *   bun run scripts/create-openkauai-series.ts          # fetch, create
 *   bun run scripts/create-openkauai-series.ts --load   # fetch, create, load
 *
 * Needs the openkauai seed migration (20261215000000_seed_openkauai_ingest).
 */
import CategoryCollection from "@catalog/collections/category-collection";
import DataListCollection from "@catalog/collections/data-list-collection";
import DataPointCollection from "@catalog/collections/data-point-collection";
import LoaderCollection from "@catalog/collections/loader-collection";
import MeasurementCollection from "@catalog/collections/measurement-collection";
import SeriesCollection from "@catalog/collections/series-collection";
import { mysql } from "@database/mysql";

import { runFetch } from "@/core/ingest/run";
import type { STATUSES } from "@/core/ingest/sources/openkauai/parse";

const DRY_RUN = process.argv.includes("--dry-run");
const LOAD = process.argv.includes("--load");
const UNIVERSE = "UHERO";
const GEO = "KAU";
const SOURCE_LINK = "https://www.openkauai.org/search";
const SOURCE = {
  description: "Activities & Attractions Association of Hawaii, Open Kauai",
  link: "https://www.openkauai.org/",
};
const UNIT = { short: "No. Bus.", long: "Number of Businesses" };
const DATA_LIST = "Open Kauai Business Status";
const CATEGORY = {
  name: "Kauai Business Reopening Status",
  parent: "Employment",
  description:
    "Number of Kauai businesses by operating status, as listed on Open Kauai (openkauai.org)",
};

type Status = (typeof STATUSES)[number];

/** Measurement prefix (series names add NS), status, portal name. */
const MEASUREMENTS: ReadonlyArray<[string, Status, string]> = [
  ["BIZOPEN", "Open", "Businesses Open"],
  ["BIZLIM", "Open - Limited", "Businesses Open, Limited Service"],
  ["BIZREOP", "Reopening Soon", "Businesses Reopening Soon"],
  ["BIZCLOSED", "Temporarily Closed", "Businesses Temporarily Closed"],
  ["BIZUNCONF", "Status Unconfirmed", "Businesses with Status Unconfirmed"],
];

type SeriesDef = {
  name: string;
  eval: string;
  decimals: number;
  description: string;
};

/** Weekly first: the aggregates load from it. */
function seriesFor(prefix: string, status: Status): SeriesDef[] {
  const weekly = `${prefix}NS@${GEO}.W`;
  const counted = `Open Kauai listings with status "${status}", all categories and areas`;
  return [
    {
      name: weekly,
      eval: `Series.load_from_extract("openkauai", { status: "${status}", category: "All", area: "All" })`,
      decimals: 0,
      description: `${counted}; last pull of the week ending Saturday`,
    },
    {
      name: `${prefix}NS@${GEO}.M`,
      eval: `"${weekly}".ts.aggregate(:month, :average)`,
      decimals: 1,
      description: `${counted}; monthly average of the weekly counts`,
    },
    {
      name: `${prefix}NS@${GEO}.Q`,
      eval: `"${weekly}".ts.aggregate(:quarter, :average)`,
      decimals: 1,
      description: `${counted}; quarterly average of the weekly counts`,
    },
  ];
}

// ─── Reference rows ─────────────────────────────────────────────────

async function geographyId(): Promise<number> {
  const rows = await mysql<{ id: number }>`
    SELECT id FROM geographies WHERE universe = ${UNIVERSE} AND handle = ${GEO} LIMIT 1
  `;
  if (!rows[0]) throw new Error(`no ${UNIVERSE} geography ${GEO}`);
  return rows[0].id;
}

async function ensureSource(): Promise<number> {
  const rows = await mysql<{ id: number }>`
    SELECT id FROM sources WHERE universe = ${UNIVERSE} AND description = ${SOURCE.description} LIMIT 1
  `;
  if (rows[0]) return rows[0].id;
  console.log(`create  source "${SOURCE.description}"`);
  if (DRY_RUN) return -1;
  await mysql`
    INSERT INTO sources (universe, description, link, created_at, updated_at)
    VALUES (${UNIVERSE}, ${SOURCE.description}, ${SOURCE.link}, NOW(), NOW())
  `;
  return ensureSource();
}

async function ensureUnit(): Promise<number> {
  const rows = await mysql<{ id: number }>`
    SELECT id FROM units
    WHERE universe = ${UNIVERSE} AND short_label = ${UNIT.short} AND long_label = ${UNIT.long}
    ORDER BY id LIMIT 1
  `;
  if (rows[0]) return rows[0].id;
  console.log(`create  unit "${UNIT.long}"`);
  if (DRY_RUN) return -1;
  await mysql`
    INSERT INTO units (universe, short_label, long_label, created_at, updated_at)
    VALUES (${UNIVERSE}, ${UNIT.short}, ${UNIT.long}, NOW(), NOW())
  `;
  return ensureUnit();
}

async function findMeasurementId(prefix: string): Promise<number | null> {
  const rows = await mysql<{ id: number }>`
    SELECT id FROM measurements WHERE universe = ${UNIVERSE} AND prefix = ${prefix} LIMIT 1
  `;
  return rows[0]?.id ?? null;
}

/** The top-level category the new one goes under, right below the root. */
async function parentCategoryId(): Promise<number> {
  const rows = await mysql<{ id: number }>`
    SELECT c.id FROM categories c
    JOIN categories root ON root.universe = c.universe
      AND root.ancestry IS NULL AND c.ancestry = CAST(root.id AS CHAR)
    WHERE c.universe = ${UNIVERSE} AND c.name = ${CATEGORY.parent}
  `;
  if (rows.length !== 1) {
    throw new Error(
      `expected one "${CATEGORY.parent}" category, found ${rows.length}`,
    );
  }
  return rows[0].id;
}

async function ensureDataList(): Promise<number> {
  const rows = await mysql<{ id: number }>`
    SELECT id FROM data_lists WHERE universe = ${UNIVERSE} AND name = ${DATA_LIST} LIMIT 1
  `;
  console.log(`${rows[0] ? "exists " : "create "} data list "${DATA_LIST}"`);
  if (rows[0]) return rows[0].id;
  if (DRY_RUN) return -1;
  return (
    await DataListCollection.create({ universe: UNIVERSE, name: DATA_LIST })
  ).id;
}

async function ensureCategory(
  parentId: number,
  dataListId: number,
  geoId: number,
): Promise<void> {
  const rows = await mysql<{ id: number }>`
    SELECT id FROM categories WHERE universe = ${UNIVERSE} AND name = ${CATEGORY.name} LIMIT 1
  `;
  console.log(
    `${rows[0] ? "exists " : "create "} category "${CATEGORY.parent} > ${CATEGORY.name}"${rows[0] ? "" : " (hidden)"}`,
  );
  if (rows[0] || DRY_RUN) return;
  await CategoryCollection.create({
    parentId,
    universe: UNIVERSE,
    name: CATEGORY.name,
    description: CATEGORY.description,
    dataListId,
    defaultGeoId: geoId,
    defaultFreq: "W",
    hidden: true,
  });
}

// ─── Main ────────────────────────────────────────────────────────────

async function main() {
  const geoId = await geographyId();
  const parentId = await parentCategoryId();

  // A load statement is checked against the latest extract when it is
  // saved, so there must be one. The fetch runs the extractor too.
  if (!DRY_RUN) {
    const f = await runFetch("openkauai", { triggeredBy: "cli" });
    console.log(`fetch: ${f.status}`);
    if (f.status === "failed") process.exit(1);
  }

  const sourceId = await ensureSource();
  const unitId = await ensureUnit();
  const dataListId = await ensureDataList();

  let seriesCreated = 0;
  let loadersAdded = 0;
  for (const [prefix, status, dataPortalName] of MEASUREMENTS) {
    let measurementId = await findMeasurementId(prefix);
    console.log(
      `${measurementId ? "exists " : "create "} ${prefix}  "${dataPortalName}"`,
    );
    if (!measurementId && !DRY_RUN) {
      const m = await MeasurementCollection.create({
        universe: UNIVERSE,
        prefix,
        dataPortalName,
        unitId,
        sourceId,
        sourceLink: SOURCE_LINK,
        decimals: 0,
        seasonalAdjustment: "not_seasonally_adjusted",
      });
      measurementId = m.id;
    }
    if (!DRY_RUN) {
      await DataListCollection.addMeasurement(dataListId, measurementId!);
    }

    for (const d of seriesFor(prefix, status)) {
      const existing = await SeriesCollection.findByNameAndUniverse(
        d.name,
        UNIVERSE,
      );
      console.log(
        `  ${existing ? "exists " : "create "} ${d.name.padEnd(18)} ${d.eval}`,
      );
      if (DRY_RUN) continue;

      let seriesId = existing?.id ?? null;
      if (!seriesId) {
        const s = await SeriesCollection.create({
          universe: UNIVERSE,
          name: d.name,
          geographyId: geoId,
          unitId,
          sourceId,
          sourceLink: SOURCE_LINK,
          dataPortalName,
          description: d.description,
          decimals: d.decimals,
          seasonalAdjustment: "not_seasonally_adjusted",
        });
        seriesId = s.id!;
        seriesCreated++;
      }
      await MeasurementCollection.addSeries(measurementId!, seriesId);

      const loaders = await LoaderCollection.getBySeriesId(seriesId);
      if (!loaders.some((l) => l.eval === d.eval)) {
        await LoaderCollection.create({
          seriesId,
          code: d.eval,
          priority: 100,
          scale: 1,
          presaveHook: "",
          clearBeforeLoad: false,
          pseudoHistory: false,
          universe: UNIVERSE,
        });
        loadersAdded++;
      }
    }
  }
  await ensureCategory(parentId, dataListId, geoId);
  if (DRY_RUN) {
    console.log("\nNothing written. Run without --dry-run to create.");
    process.exit(0);
  }
  console.log(
    `\nseries created: ${seriesCreated}, loaders added: ${loadersAdded}`,
  );

  let errors = 0;
  if (LOAD) {
    for (const [prefix, status] of MEASUREMENTS) {
      for (const d of seriesFor(prefix, status)) {
        const s = await SeriesCollection.findByNameAndUniverse(
          d.name,
          UNIVERSE,
        );
        if (!s) continue;
        for (const loader of await LoaderCollection.getEnabledBySeriesId(
          s.id!,
        )) {
          const res = await LoaderCollection.reload({
            loader,
            clearFirst: false,
          });
          console.log(
            `${res.status.padEnd(7)} ${d.name.padEnd(18)} ${res.message ?? ""}`,
          );
          if (res.status === "error") errors++;
        }
        await DataPointCollection.updatePublicDataPointsForSeries(
          s.id!,
          UNIVERSE,
        );
      }
    }
  }
  process.exit(errors ? 1 : 0);
}

await main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
