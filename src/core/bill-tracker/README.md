# Bill Tracker

Follows Hawaii State Legislature bills that mention UHERO, the University,
task forces, working groups and the Maui wildfire studies. Ported from UHU
(`uhu/app/(main)/bill-tracker`, `actions/bills.tsx`, `/api/cron`).

- **Page:** `/bill-tracker` (rail icon "Bills"). Admin/dev by manifest;
  UHERO `internal` users through `role_permissions` (`bill-tracker`
  create/read/update), editable on the admin Permissions page.
- **Daily sync:** the `bill-tracker.sync` job, 7:30 AM HST on the production
  worker (`src/core/workers/scheduler.ts`). It searches LegiScan's current
  Hawaii session for `DEFAULT_QUERY`, adds new matches, refreshes every
  tracked bill whose `change_hash` moved (including hand-tracked ones), and
  texts the digest to opted-in users. No changes, no text.
- **Tables:** `tracked_bills`, `bill_tracker_subscribers`
  (migration `20261224000000_create_bill_tracker`).

| File                 | What                                                              |
| -------------------- | ----------------------------------------------------------------- |
| `config.ts`          | Default terms, query builder, status labels, session dates        |
| `legiscan.ts`        | LegiScan API client (`getSearch`, `getMasterList`, `getBill`)     |
| `sync.ts`            | The daily sync and SMS digest (`planSync`/`buildDigest` are pure) |
| `bill-collection.ts` | `tracked_bills` / `bill_tracker_subscribers` queries              |
| `types.ts`           | Types shared with the page                                        |

## Env

```
LEGISCAN_KEY=...                        # required (UHU's key works)
TWILIO_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE   # texts (see src/core/mailers)
SMS_DISABLED=1                          # log texts instead of sending
```

## CLI

```bash
bun run bills sync --dry-run   # what would change; writes nothing, texts nobody
bun run bills sync --no-sms    # write, don't text
bun run bills enqueue          # run the scheduled job on the worker now
bun run bills import-uhu --url mysql://user:pass@host/uhu   # one-time UHU copy
```

`import-uhu` copies UHU's `Bill` rows (UTC timestamps → HST) and SMS opt-ins
(matched to udaman users by email). It skips rows already present, so it's
safe to re-run. Run `bills sync --no-sms` once afterwards so the first
scheduled run doesn't text a backlog.

## Each session

1. Add the session's deadlines to `SESSION_CALENDARS` in `config.ts` from the
   Legislature's calendar (capitol.hawaii.gov → Session Calendar) and clear
   `provisional` once they're confirmed. The page shows the first session
   that hasn't adjourned yet.
2. Nothing else: LegiScan's search and master list follow the current
   session on their own.

At a rollover LegiScan opens the new session's master list (empty) while
search still returns the old session's bills. The sync then keeps stored
statuses and looks up new bills' statuses with `getBill` instead of
resetting them to "Pre-filed". Bills carry over only into even years, so the
page offers the "carried over" filter only then.

## Differences from UHU

- No SSE stream: the page shows bills added/updated in the last 24 hours
  from the table (the worker and web server are separate processes).
- Hand-tracked bills are refreshed too (UHU only refreshed default-query hits).
- Search queries are URL-encoded (UHU sent `+"term"` as a space).
- Long digests are split under Twilio's 1600-character limit.
- "Active" means an action since the most recent passed deadline (UHU
  compared against the next deadline, so it was always empty).
- Search shows the top 50 hits by relevance (LegiScan's first page), as UHU
  did; the page says when there are more.
