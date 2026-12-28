-- Bill Tracker, ported from UHU (src/core/bill-tracker).
--
-- tracked_bills             Hawaii State Legislature bills, keyed by LegiScan's
--                           bill_id. Upserted by the daily bill-tracker.sync job
--                           and by "Track bill" in the UI. last_action_date is
--                           LegiScan's "YYYY-MM-DD" text (a calendar date).
-- bill_tracker_subscribers  per-user SMS digest opt-in (replaces UHU's
--                           User.phone / User.smsNotifications columns).
--
-- All DATETIMEs are HST wall-clock (NOW()).

CREATE TABLE `tracked_bills` (
  `bill_id`          INT          NOT NULL,
  `bill_number`      VARCHAR(50)  NOT NULL,
  `change_hash`      VARCHAR(255) NOT NULL,
  `title`            TEXT         NULL,
  `status`           VARCHAR(64)  NULL,
  `last_action`      TEXT         NULL,
  `last_action_date` VARCHAR(10)  NULL,
  `relevance`        INT          NULL,
  `state`            VARCHAR(10)  NULL,
  `url`              TEXT         NULL,
  `text_url`         TEXT         NULL,
  `research_url`     TEXT         NULL,
  `source`           VARCHAR(16)  NOT NULL DEFAULT 'search',
  `added_by`         INT          NULL,
  `created_at`       DATETIME(0)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`       DATETIME(0)  NULL,
  PRIMARY KEY (`bill_id`),
  INDEX `idx_tracked_bills_last_action_date` (`last_action_date`),
  INDEX `idx_tracked_bills_updated_at` (`updated_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `bill_tracker_subscribers` (
  `user_id`     INT          NOT NULL,
  `phone`       VARCHAR(20)  NOT NULL,
  `sms_enabled` TINYINT(1)   NOT NULL DEFAULT 0,
  `created_at`  DATETIME(0)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME(0)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_bill_tracker_subscribers_user`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Permissions. The rail entry is admin/dev in the route manifest; UHERO staff
-- (internal) get it through these rows, as with the Data Registry. Internal
-- users may search, track bills (create) and manage their own SMS settings
-- (update); nobody but admin/dev deletes. Admins can retune this on the
-- admin Permissions page.
INSERT INTO `role_permissions` (`role`, `resource`, `action`, `allowed`)
SELECT r.role, 'bill-tracker', a.action,
       r.role IN ('dev', 'admin')
       OR (r.role = 'internal' AND a.action IN ('create', 'read', 'update'))
FROM (
  SELECT 'dev' AS role UNION ALL SELECT 'admin' UNION ALL SELECT 'internal'
  UNION ALL SELECT 'fellow' UNION ALL SELECT 'fsonly' UNION ALL SELECT 'external'
  UNION ALL SELECT 'mcp-only'
) r
CROSS JOIN (
  SELECT 'create' AS action UNION ALL SELECT 'read' UNION ALL SELECT 'update'
  UNION ALL SELECT 'delete'
) a
-- (WHERE ends the join, so ON DUPLICATE KEY isn't read as its condition)
WHERE TRUE
ON DUPLICATE KEY UPDATE `allowed` = VALUES(`allowed`), `updated_at` = NOW();
