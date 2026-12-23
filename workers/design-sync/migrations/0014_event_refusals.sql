-- Refused POST /v1/events batches, counted per UTC day and reason ('parse',
-- 'name', 'detail', 'cap', 'size'), so a client bug that loses events shows up.
-- Only the count is kept: no payload, no install id, no IP, no user agent.
-- Undo: DROP TABLE hd_event_refusals;
CREATE TABLE IF NOT EXISTS hd_event_refusals (day INTEGER NOT NULL, reason TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, reason));
