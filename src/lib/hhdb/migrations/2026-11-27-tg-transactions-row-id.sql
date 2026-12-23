-- Surrogate primary key for tg_transactions.
--
-- Title Guaranty renumbered its document ids without notice, so `id` can no
-- longer be trusted as unique or stable. `row_id` becomes our own
-- AUTO_INCREMENT primary key; `id` keeps a plain (non-unique) index for
-- lookups. `row_hash` (CHAR(32), an MD5 of the record) is filled by the TG
-- fetch script, which is now responsible for deduping on it.
--
-- ALREADY APPLIED on the remote hhdb (2026-11-27). Recorded here so the
-- history matches src/lib/hhdb/tg_transactions.sql. Rebuilds the clustered
-- index of a ~3.7M-row table: run in a quiet window if re-applying elsewhere.
ALTER TABLE `tg_transactions`
  DROP PRIMARY KEY,
  ADD COLUMN row_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT FIRST,
  ADD PRIMARY KEY (row_id),
  ADD KEY id (id),
  ADD COLUMN row_hash CHAR(32) DEFAULT NULL;
