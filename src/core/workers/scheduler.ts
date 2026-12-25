import { createLogger } from "@/core/observability/logger";
import { APP_ENV, isProduction } from "@/lib/app-env";

import { syncIngestSchedules } from "./ingest-schedules";
import { defaultQueue, heavyQueue, JobName } from "./queues";

const log = createLogger("worker.scheduler");

/**
 * Remove all job schedulers from Redis. Called outside production
 * (APP_ENV !== "production") to prevent stale schedulers (persisted from prior runs)
 * from firing unexpectedly.
 */
async function removeAllSchedulers(): Promise<void> {
  let removed = 0;
  for (const queue of [defaultQueue, heavyQueue]) {
    const schedulers = await queue.getJobSchedulers();
    for (const s of schedulers) {
      await queue.removeJobScheduler(s.key);
      removed++;
    }
  }
  if (removed > 0) {
    log.info("Removed %d stale scheduler(s) from Redis", removed);
  }
}

/**
 * Scheduler keys that moved from `default` to `heavy` (2026-09-03). Job
 * schedulers persist in Redis per queue, so without this the old
 * default-queue copies would keep firing alongside the new ones.
 */
const MOVED_TO_HEAVY = [
  "scheduled:update-public",
  "scheduled:dependency-reset",
  "scheduled:batch-reload",
  "scheduled:reload-tour-ocup",
  "scheduled:reload-bea",
  "scheduled:reload-bls-morning",
  "scheduled:reload-bls-midday",
  "scheduled:reload-sa",
  "scheduled:reload-vap-hi",
  "scheduled:reload-uic",
];

async function removeMovedSchedulers(): Promise<void> {
  const existing = new Set(
    (await defaultQueue.getJobSchedulers()).map((s) => s.key),
  );
  for (const key of MOVED_TO_HEAVY) {
    if (!existing.has(key)) continue;
    await defaultQueue.removeJobScheduler(key);
    log.info("Removed %s from default queue (now on heavy)", key);
  }
}

/**
 * Register cron schedules using BullMQ v5's `upsertJobScheduler`.
 * Called once at worker startup. Idempotent — safe to call on every restart.
 * All cron times are in Pacific/Honolulu (HST, UTC-10, no DST).
 */
export async function registerSchedules(): Promise<void> {
  // Only the real production worker fires scheduled jobs. Staging/local
  // jobs are triggered manually.
  if (!isProduction) {
    log.info("Skipping cron schedules (APP_ENV=%s)", APP_ENV);
    await removeAllSchedulers();
    return;
  }

  const tz = "Pacific/Honolulu";

  await removeMovedSchedulers();

  // ─── Exports ────────────────────────────────────────────────────────

  // TSD Export — daily at 8:50 AM HST
  await defaultQueue.upsertJobScheduler(
    "scheduled:tsd-export",
    { pattern: "50 8 * * *", tz },
    { name: JobName.TSD_EXPORT, data: {} },
  );
  log.info("Registered schedule: tsd-export (daily 8:50 AM HST)");

  // Kauai dashboard export — Saturday 1:00 PM HST
  await defaultQueue.upsertJobScheduler(
    "scheduled:kauai-export",
    { pattern: "0 13 * * 6", tz },
    { name: JobName.KAUAI_EXPORT, data: {} },
  );
  log.info("Registered schedule: kauai-export (Saturday 1:00 PM HST)");

  // ─── Bill Tracker ───────────────────────────────────────────────────

  // LegiScan sync + SMS digest of the previous day's bill actions — daily
  // 7:30 AM HST. No-ops (and texts nobody) when nothing changed, so it can
  // run year-round; LegiScan follows the current session on its own.
  await defaultQueue.upsertJobScheduler(
    "scheduled:bill-tracker-sync",
    { pattern: "30 7 * * *", tz },
    { name: JobName.BILL_TRACKER_SYNC, data: {} },
  );
  log.info("Registered schedule: bill-tracker-sync (daily 7:30 AM HST)");

  // ─── Ops (docs/2026-11-13-ops-agent-design.md) ─────────────────────

  // Daily ops pass — 5:00 AM HST: detectors, re-check the proposals waiting
  // for review (fresh dry runs), and the daily digest. The nightly batch
  // also enqueues a reconcile when it finishes.
  await defaultQueue.upsertJobScheduler(
    "scheduled:ops-reconcile-daily",
    { pattern: "0 5 * * *", tz },
    { name: JobName.OPS_RECONCILE, data: { universe: "UHERO", daily: true } },
  );
  log.info("Registered schedule: ops-reconcile-daily (daily 5:00 AM HST)");

  // Hourly ops reconcile during the workday (7:35 AM–5:35 PM HST), so fixes
  // made in the app or Slack close their issues within the hour.
  await defaultQueue.upsertJobScheduler(
    "scheduled:ops-reconcile",
    { pattern: "35 7-17 * * *", tz },
    { name: JobName.OPS_RECONCILE, data: { universe: "UHERO" } },
  );
  log.info("Registered schedule: ops-reconcile (hourly 7:35 AM–5:35 PM HST)");

  // ─── Public data ────────────────────────────────────────────────────

  // Update Public Data Points — 5x daily at 7:15 AM, 11:01 AM, 1:01 PM,
  // 3:01 PM, 5:01 PM HST. These, plus the one the nightly batch enqueues,
  // are the only sweeps: targeted reloads no longer request one (matches
  // Rails, which swept 4x/day + after the nightly). The 7:15 run is what
  // publishes the 6:00 BEA and 6:30 BLS reloads before the workday.
  await heavyQueue.upsertJobScheduler(
    "scheduled:update-public",
    { pattern: "15 7 * * *", tz },
    { name: JobName.UPDATE_PUBLIC, data: {} },
  );
  await heavyQueue.upsertJobScheduler(
    "scheduled:update-public-afternoon",
    { pattern: "1 11,13,15,17 * * *", tz },
    { name: JobName.UPDATE_PUBLIC, data: {} },
  );
  log.info(
    "Registered schedule: update-public (07:15, 11:01, 13:01, 15:01, 17:01 HST)",
  );

  // ─── Admin / maintenance ────────────────────────────────────────────

  // Reset dependency depth — 6:09 PM HST daily
  await heavyQueue.upsertJobScheduler(
    "scheduled:dependency-reset",
    { pattern: "9 18 * * *", tz },
    { name: JobName.DEPENDENCY_RESET, data: {} },
  );
  log.info("Registered schedule: dependency-reset (daily 6:09 PM HST)");

  // Purge old stuff — 7:40 PM HST daily
  await defaultQueue.upsertJobScheduler(
    "scheduled:purge-old",
    { pattern: "40 19 * * *", tz },
    { name: JobName.PURGE_OLD, data: {} },
  );
  log.info("Registered schedule: purge-old (daily 7:40 PM HST)");

  // ─── Nightly batch reload ───────────────────────────────────────────

  // The (in)famous "Nightly Reload" — 7:44 PM HST daily
  await heavyQueue.upsertJobScheduler(
    "scheduled:batch-reload",
    { pattern: "44 19 * * *", tz },
    {
      name: JobName.BATCH_RELOAD,
      data: {
        excludeSearches: [
          "#load_api_bls",
          "#load_api_bea",
          "#tour_ocup%Y",
          "#sa_jobs.csv",
        ],
        updatePublic: true,
      },
    },
  );
  log.info("Registered schedule: batch-reload (daily 7:44 PM HST)");

  // ─── Targeted reloads ──────────────────────────────────────────────

  // Tour occupancy — 3:00 AM HST daily
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-tour-ocup",
    { pattern: "0 3 * * *", tz },
    {
      name: JobName.RELOAD_TOUR_OCUP,
      data: {
        name: "tour_ocup",
        search: "#tour_ocup%Y",
        nightly: true,
        updatePublic: false,
      },
    },
  );
  log.info("Registered schedule: reload-tour-ocup (daily 3:00 AM HST)");

  // BEA — 6:00 AM HST daily
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-bea",
    { pattern: "0 6 * * *", tz },
    {
      name: JobName.RELOAD_BEA,
      data: {
        name: "bea",
        search: "#load_api_bea",
        nightly: true,
        updatePublic: false,
        groupSize: 10,
      },
    },
  );
  log.info("Registered schedule: reload-bea (daily 6:00 AM HST)");

  // BLS loaders: the legacy API calls, and those moved to the bls extract
  // (scripts/migrate-api/bls.ts), which the ingest fetch refreshes at 6:15
  // and 10:15, just before these two reloads
  const blsSearch = "#load_api_bls,#load_from_extract..bls[^a-z_]";

  // BLS — 6:30 AM HST daily (staggered from BEA at 6:00; both are
  // published by the 7:15 sweep)
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-bls-morning",
    { pattern: "30 6 * * *", tz },
    {
      name: JobName.RELOAD_BLS,
      data: {
        name: "bls",
        search: blsSearch,
        nightly: true,
        updatePublic: false,
      },
    },
  );
  log.info("Registered schedule: reload-bls-morning (daily 6:30 AM HST)");

  // BLS — 10:20 AM HST daily (second run; published by the 11:01 sweep)
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-bls-midday",
    { pattern: "20 10 * * *", tz },
    {
      name: JobName.RELOAD_BLS,
      data: {
        name: "bls",
        search: blsSearch,
        nightly: true,
        updatePublic: false,
      },
    },
  );
  log.info("Registered schedule: reload-bls-midday (daily 10:20 AM HST)");

  // SA — 10:00 AM weekdays HST
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-sa",
    { pattern: "0 10 * * 1-5", tz },
    {
      name: JobName.RELOAD_SA,
      data: {
        name: "sa",
        search: "#sa_jobs.csv,#sa_tour.csv",
        nightly: false,
        updatePublic: false,
      },
    },
  );
  log.info("Registered schedule: reload-sa (weekdays 10:00 AM HST)");

  // VAP HI — 4:15 PM weekdays HST
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-vap-hi",
    { pattern: "15 16 * * 1-5", tz },
    {
      name: JobName.RELOAD_VAP_HI,
      data: {
        name: "vaphid",
        search: "^vap ~ns$ @hi .d",
        nightly: true,
        updatePublic: false,
      },
    },
  );
  log.info("Registered schedule: reload-vap-hi (weekdays 4:15 PM HST)");

  // UIC weekly — 11:00 AM Thursdays HST
  await heavyQueue.upsertJobScheduler(
    "scheduled:reload-uic",
    { pattern: "0 11 * * 4", tz },
    {
      name: JobName.RELOAD_UIC,
      data: {
        name: "uic_weekly",
        search: "#uic@hawa",
        nightly: true,
        updatePublic: false,
      },
    },
  );
  log.info("Registered schedule: reload-uic (Thursdays 11:00 AM HST)");

  // ─── Downloads ─────────────────────────────────────────────────────

  // PV_HON download — 9:15 AM HST daily
  await defaultQueue.upsertJobScheduler(
    "scheduled:download-pvhon",
    { pattern: "15 9 * * *", tz },
    {
      name: JobName.DOWNLOAD,
      data: { handle: "PV_HON@hawaii.gov" },
    },
  );
  log.info("Registered schedule: download-pvhon (daily 9:15 AM HST)");

  // ─── Ingest (data_downloaders.schedule) ────────────────────────────
  // Fetch, then extract the dependent extractors. Never triggers reloads.
  await syncIngestSchedules();

  // ─── Scrapers ──────────────────────────────────────────────────────

  // MLS listings (HiCentral) — 4:30 AM HST daily. Open listings only;
  // ~250 list pages plus the day's new/changed/departed detail pages at one
  // request every ~2s. Keeps no HTML (per-day temp dir only), so it needs no
  // NAS — `mls backfill`, run by hand on a NAS host, is what saves pages.
  await defaultQueue.upsertJobScheduler(
    "scheduled:mls-daily-hicentral",
    { pattern: "30 4 * * *", tz },
    {
      name: JobName.MLS_DAILY,
      data: { site: "hicentral" },
    },
  );
  log.info("Registered schedule: mls-daily-hicentral (daily 4:30 AM HST)");

  // MLS listings (hawaiirealestatesearch.com) — 5:15 AM HST daily, after
  // hicentral so listings both sites carry are already owned by the richer
  // source and cost this run no detail fetch. robots.txt asks for a 5s crawl
  // delay: ~240 list pages ≈ 25 min, plus the day's new/changed/departed.
  await defaultQueue.upsertJobScheduler(
    "scheduled:mls-daily-hres",
    { pattern: "15 5 * * *", tz },
    {
      name: JobName.MLS_DAILY,
      data: { site: "hres" },
    },
  );
  log.info("Registered schedule: mls-daily-hres (daily 5:15 AM HST)");

  log.info("All schedules registered");
}
