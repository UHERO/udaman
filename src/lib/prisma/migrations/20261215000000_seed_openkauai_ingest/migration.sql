-- Seed the Open Kauaʻi ingest source (src/core/ingest/sources/openkauai):
-- one downloader storing the site's two Apps Script datasets (search: every
-- listing; map: coordinates), one extractor counting listings per week by
-- status, category and area. The site only shows the present, so each pull
-- adds one week: Saturdays at 6:00 HST, the day that dates a weekly series.
-- The deployment ids can change; the current ones are in the
-- script.google.com/macros/s/<ID>/exec URLs in the HTML of
-- openkauai.org/search and /map. Idempotent.

INSERT IGNORE INTO `data_downloaders`
  (`handle`, `source_key`, `strategy`, `config`, `schedule`, `enabled`, `notes`, `created_at`, `updated_at`)
VALUES
  ('openkauai', 'openkauai', 'custom',
   '{"searchDeploymentId": "AKfycbw5HlkDwUbSad-3dzYJ8vYF7flkkemN2s8MdxIALhFWLYOP9lI4jfHakPNF9k8ppF0jZQ", "mapDeploymentId": "AKfycbwb7LuKUqcayoOXj_p3HxAf0Oh-Ye7toRot57l2ys8eSNUQtqTSypJByN4B5KPHfZnHbA"}',
   '0 6 * * 6', 1,
   'Open Kauaʻi (openkauai.org, run by A3H): the Search and Map Apps Script datasets, read-only calls getBootstrapData and getMapData. Undocumented; if a fetch fails, check the deployment ids in the HTML of /search and /map.',
   NOW(), NOW());

INSERT IGNORE INTO `data_extractors`
  (`handle`, `source_key`, `config`, `enabled`, `notes`, `created_at`, `updated_at`)
VALUES
  ('openkauai', 'openkauai', '{}', 1,
   'Open Kauaʻi listing counts per week (ending Saturday): status, category, area, each with an "All" total.',
   NOW(), NOW());

INSERT IGNORE INTO `extractor_inputs` (`extractor_id`, `downloader_id`, `role`)
SELECT e.id, d.id, NULL
FROM `data_extractors` e
JOIN `data_downloaders` d ON d.handle = 'openkauai'
WHERE e.handle = 'openkauai';
