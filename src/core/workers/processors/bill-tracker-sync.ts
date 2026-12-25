import type { Job } from "bullmq";

import { runBillSync } from "@/core/bill-tracker/sync";
import { createLogger } from "@/core/observability/logger";

import type { BillTrackerSyncJobData } from "../queues";

const log = createLogger("worker.bill-tracker-sync");

export async function processBillTrackerSync(job: Job): Promise<string> {
  const data = (job.data ?? {}) as BillTrackerSyncJobData;
  const summary = await runBillSync({
    noSms: data.noSms,
    onLog: (msg) => void job.log(msg),
  });
  const result =
    `${summary.added.length} new, ${summary.updated.length} updated` +
    (summary.smsSent || summary.smsFailed
      ? `; ${summary.smsSent} SMS sent, ${summary.smsFailed} failed`
      : "");
  log.info({ session: summary.sessionName }, `Bill Tracker sync: ${result}`);
  if (summary.smsFailed && !summary.smsSent) {
    throw new Error(
      `Bill Tracker sync saved bills but every SMS failed (${result})`,
    );
  }
  return result;
}
