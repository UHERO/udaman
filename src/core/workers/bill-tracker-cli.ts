import { toHstSql } from "@catalog/utils/time";
import { mysql } from "@database/mysql";
import { SQL } from "bun";

import { runBillSync } from "@/core/bill-tracker/sync";
import { createLogger } from "@/core/observability/logger";

import { enqueueBillTrackerSync } from "./enqueue";

// Ensure all date operations use Hawaii Standard Time.
process.env.TZ = "Pacific/Honolulu";

const log = createLogger("bill-tracker-cli");

function usage(): never {
  console.log(`
Usage: bun run bills <command> [options]

  sync         Run the daily LegiScan sync here, in this process
    --dry-run    Show what would be added/updated; write nothing, text nobody
    --no-sms     Write to the DB but text nobody
  enqueue      Queue the sync on the worker (same job the 7:30 AM schedule runs)
    --no-sms
  import-uhu   One-time copy of UHU's Bill table and SMS opt-ins into
               tracked_bills / bill_tracker_subscribers. Existing rows are
               left alone, so it is safe to re-run.
    --url <mysql://…>  UHU database (default $UHU_DATABASE_URL)
    --dry-run

Needs LEGISCAN_KEY (sync), and TWILIO_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE
to send texts (SMS_DISABLED=1 skips them).
`);
  process.exit(1);
}

type UhuBill = {
  bill_id: number;
  bill_number: string;
  change_hash: string;
  last_action: string | null;
  last_action_date: string | null;
  relevance: number | null;
  research_url: string | null;
  state: string | null;
  status: string | null;
  text_url: string | null;
  title: string | null;
  url: string | null;
  created_at: Date;
  last_updated: Date | null;
};

/**
 * UHU's columns came from Prisma, which stores UTC; udaman DATETIMEs are HST
 * wall-clock. The driver reads UHU's UTC values as true instants, so
 * toHstSql gives the matching HST wall-clock.
 */
async function importUhu(url: string, dryRun: boolean): Promise<void> {
  const uhu = new SQL(url);
  try {
    const bills = await uhu<UhuBill[]>`SELECT * FROM Bill`;
    const users = await uhu<
      { email: string | null; phone: string | null; smsNotifications: number }[]
    >`SELECT email, phone, smsNotifications FROM User
      WHERE smsNotifications = 1 AND phone IS NOT NULL AND phone <> ''`;
    console.log(
      `UHU: ${bills.length} bills, ${users.length} SMS subscriber(s)`,
    );

    const existing = new Set(
      (await mysql<{ bill_id: number }>`SELECT bill_id FROM tracked_bills`).map(
        (r) => r.bill_id,
      ),
    );
    const toAdd = bills.filter((b) => !existing.has(b.bill_id));
    console.log(
      `${toAdd.length} bill(s) to import (${bills.length - toAdd.length} already present)`,
    );

    if (!dryRun) {
      for (const b of toAdd) {
        await mysql`
          INSERT INTO tracked_bills
            (bill_id, bill_number, change_hash, title, status, last_action,
             last_action_date, relevance, state, url, text_url, research_url,
             source, created_at, updated_at)
          VALUES
            (${b.bill_id}, ${b.bill_number}, ${b.change_hash}, ${b.title},
             ${b.status}, ${b.last_action}, ${b.last_action_date?.slice(0, 10) ?? null},
             ${b.relevance}, ${b.state}, ${b.url}, ${b.text_url},
             ${b.research_url}, 'search', ${toHstSql(b.created_at)},
             ${b.last_updated ? toHstSql(b.last_updated) : null})
        `;
      }
    }

    for (const u of users) {
      if (!u.email || !u.phone) continue;
      const match = await mysql<{ id: number }>`
        SELECT id FROM users WHERE email = ${u.email} LIMIT 1
      `;
      if (!match[0]) {
        console.log(`  skip SMS opt-in: no udaman account for ${u.email}`);
        continue;
      }
      console.log(`  SMS opt-in → user ${match[0].id}`);
      if (dryRun) continue;
      await mysql`
        INSERT IGNORE INTO bill_tracker_subscribers
          (user_id, phone, sms_enabled, created_at, updated_at)
        VALUES (${match[0].id}, ${u.phone}, 1, NOW(), NOW())
      `;
    }
    console.log(dryRun ? "Dry run: nothing written" : "Import complete");
  } finally {
    await uhu.close();
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") usage();
  const flag = (name: string) => rest.includes(name);

  switch (command) {
    case "sync": {
      const summary = await runBillSync({
        dryRun: flag("--dry-run"),
        noSms: flag("--no-sms"),
        onLog: (m) => console.log(m),
      });
      console.log(
        `Done: ${summary.added.length} new, ${summary.updated.length} updated, ` +
          `${summary.smsSent} SMS sent, ${summary.smsFailed} failed`,
      );
      break;
    }
    case "enqueue": {
      const job = await enqueueBillTrackerSync({ noSms: flag("--no-sms") });
      console.log(`Queued ${job.name} (${job.id})`);
      break;
    }
    case "import-uhu": {
      const i = rest.indexOf("--url");
      const url = i >= 0 ? rest[i + 1] : process.env.UHU_DATABASE_URL;
      if (!url) {
        console.error("Pass --url or set UHU_DATABASE_URL");
        process.exit(1);
      }
      await importUhu(url, flag("--dry-run"));
      break;
    }
    default:
      usage();
  }
  process.exit(0);
}

main().catch((err) => {
  log.error({ err }, "bill-tracker-cli failed");
  console.error(err);
  process.exit(1);
});
