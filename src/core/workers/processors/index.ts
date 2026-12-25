import {
  DbedtUploadCollection,
  DvwUploadCollection,
  UniverseUploadCollection,
} from "@catalog/collections/universe-upload-collection";
import type { Job } from "bullmq";

import { withHeavyDbLock, type HeavyDbLockContext } from "@/lib/mysql/db-lock";

import { JobName } from "../queues";
import { processAdminAction } from "./admin-action";
import { processApiDvwReload } from "./api-dvw-reload";
import { processBatchReload } from "./batch-reload";
import { processBillTrackerSync } from "./bill-tracker-sync";
import {
  processClipboardAction,
  processClipboardLoaderReload,
} from "./clipboard-action";
import { processDbedtUpload } from "./dbedt-upload";
import { processDependencyReset } from "./dependency-reset";
import { processDownload } from "./download";
import { processDvwUpload } from "./dvw-upload";
import { processIngestExtract, processIngestFetch } from "./ingest";
import { processKauaiExport } from "./kauai-export";
import { processMlsDaily } from "./mls-daily";
import { processOpsApplyProposal, processOpsReconcile } from "./ops";
import { processPurgeOldStuff } from "./purge-old";
import { processQpubReparse } from "./qpub-reparse";
import { processReloadJob } from "./reload-job";
import { processSeriesReload } from "./series-reload";
import { processTargetedReload } from "./targeted-reload";
import { processTsdExport } from "./tsd-export";
import { processUniverseArchive } from "./universe-archive";
import { processUniversePurge } from "./universe-purge";
import { processUpdatePublic } from "./update-public";

/**
 * `ctx` is present only when the processor runs under `heavy()` /
 * `heavyPriority()`: long-running processors should pass `ctx.yieldPoint`
 * into their chunk loops so a waiting upload can take the lock between
 * chunks instead of timing out behind them.
 */
export type Processor = (job: Job, ctx?: HeavyDbLockContext) => Promise<string>;

/**
 * Wrap a processor so it runs under the cross-process heavy-DB advisory
 * lock (see src/lib/mysql/db-lock.ts). Jobs that bulk-write data_points /
 * public_data_points, or sweep whole universes, must not overlap — the
 * lock serializes them across both BullMQ workers and the web process.
 */
const heavy =
  (fn: Processor): Processor =>
  (job) =>
    withHeavyDbLock(`${job.name}#${job.id ?? "?"}`, (ctx) => fn(job, ctx));

/**
 * Like `heavy`, but raises the lock's yield flag while waiting: the
 * public sweep releases the lock at its next chunk boundary so these
 * short, user-watched jobs run within a couple of minutes instead of
 * timing out behind a long sweep. Only for jobs that are themselves
 * quick (the tour/econ uploads).
 */
const heavyPriority =
  (fn: Processor): Processor =>
  (job) =>
    withHeavyDbLock(`${job.name}#${job.id ?? "?"}`, (ctx) => fn(job, ctx), {
      priority: true,
    });

/**
 * Upload jobs have a DB row the UI polls. `executeUpload` marks it failed
 * for errors inside the load, but anything that throws *before* that —
 * a heavy-lock timeout, a staging directory the worker can't see, an
 * old-code worker choking on the payload — would otherwise leave the row
 * on "processing" until the 4-hour stale sweep. Catch here, stamp the
 * row, rethrow so BullMQ still records the failure.
 */
const uploadGuard =
  (collection: typeof UniverseUploadCollection, fn: Processor): Processor =>
  async (job) => {
    try {
      return await fn(job);
    } catch (e) {
      const uploadId = (job.data as { uploadId?: number }).uploadId;
      const msg = e instanceof Error ? e.message : String(e);
      if (uploadId != null) {
        await collection
          .updateStatus(uploadId, "fail", `Worker: ${msg}`)
          .catch(() => {
            // Row may already be stamped by executeUpload; never mask the
            // original error.
          });
      }
      throw e;
    }
  };

/**
 * Left unlocked on purpose (short, narrow, or not on the main DB):
 * SERIES_RELOAD (single loader, one short tx), CLIPBOARD_* (interactive,
 * single series), DOWNLOAD (network + small writes), TSD/KAUAI exports
 * (reads only), ADMIN_ACTION (shell commands), PURGE_OLD (small log
 * tables), QPUB_REPARSE and MLS_DAILY (housing DB, not the UHERO server
 * workload).
 */
export const processors: Record<string, Processor> = {
  [JobName.SERIES_RELOAD]: processSeriesReload,
  [JobName.RELOAD_JOB]: heavy(processReloadJob),
  [JobName.TSD_EXPORT]: processTsdExport,
  // Not wrapped in heavy(): it takes the lock itself so it can yield it
  // to priority jobs between sweep chunks (see processors/update-public.ts).
  [JobName.UPDATE_PUBLIC]: processUpdatePublic,
  [JobName.ADMIN_ACTION]: processAdminAction,
  [JobName.DBEDT_UPLOAD]: uploadGuard(
    DbedtUploadCollection,
    heavyPriority(processDbedtUpload),
  ),
  [JobName.DVW_UPLOAD]: uploadGuard(
    DvwUploadCollection,
    heavyPriority(processDvwUpload),
  ),
  [JobName.API_DVW_RELOAD]: heavy(processApiDvwReload),
  [JobName.DEPENDENCY_RESET]: heavy(processDependencyReset),
  [JobName.PURGE_OLD]: processPurgeOldStuff,
  [JobName.BATCH_RELOAD]: heavy(processBatchReload),
  [JobName.TARGETED_RELOAD]: heavy(processTargetedReload),
  [JobName.RELOAD_BLS]: heavy(processTargetedReload),
  [JobName.RELOAD_BEA]: heavy(processTargetedReload),
  [JobName.RELOAD_TOUR_OCUP]: heavy(processTargetedReload),
  [JobName.RELOAD_SA]: heavy(processTargetedReload),
  [JobName.RELOAD_VAP_HI]: heavy(processTargetedReload),
  [JobName.RELOAD_UIC]: heavy(processTargetedReload),
  [JobName.DOWNLOAD]: processDownload,
  // Ingest: network, raw files and extract CSVs only (no data_points), so
  // no heavy lock; running_since claims serialize runs of one row.
  [JobName.INGEST_FETCH]: processIngestFetch,
  [JobName.INGEST_EXTRACT]: processIngestExtract,
  [JobName.KAUAI_EXPORT]: processKauaiExport,
  [JobName.CLIPBOARD_ACTION]: processClipboardAction,
  [JobName.CLIPBOARD_LOADER_RELOAD]: processClipboardLoaderReload,
  [JobName.UNIVERSE_ARCHIVE]: heavy(processUniverseArchive),
  [JobName.UNIVERSE_PURGE]: heavy(processUniversePurge),
  [JobName.QPUB_REPARSE]: processQpubReparse,
  [JobName.MLS_DAILY]: processMlsDaily,
  // Ops: reads plus small issue-table writes; applying a proposal edits a
  // few loaders/series and queues reloads (which take their own path).
  [JobName.OPS_RECONCILE]: processOpsReconcile,
  [JobName.OPS_APPLY_PROPOSAL]: processOpsApplyProposal,
  // Bill Tracker: LegiScan API plus a few tracked_bills writes.
  [JobName.BILL_TRACKER_SYNC]: processBillTrackerSync,
};
