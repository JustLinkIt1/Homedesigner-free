-- app_first_open's landing_path (EXEC 21 Dec): the path of the first site page
-- the visitor reached (e.g. /upload-floor-plan-free/), or the app page itself
-- for a direct /app/ landing. Path only: no host, query or hash; at most 80
-- characters of a-z 0-9 / _ -. NULL on every other event and on older apps.
-- Apply before deploying the worker that writes it.
-- Undo: ALTER TABLE hd_events DROP COLUMN landing_path;
ALTER TABLE hd_events ADD COLUMN landing_path TEXT CHECK(landing_path IS NULL OR length(landing_path) <= 80);
