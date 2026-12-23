-- What customers asked the plan assistant (POST /v1/ai/plan-chat) for that it
-- could not do: the team's list of what to build next.
-- Anonymous on purpose: no account, no install id, no IP. `wanted` is the
-- assistant's own few-word English summary, scrubbed of e-mail addresses, links
-- and long numbers and cut to 160 characters (ai-chat.ts, scrub). At most 500
-- rows a day.
-- kind: missing_feature | missing_item | chat_cannot_yet | unclear
-- Undo: DROP TABLE chat_unmet;
CREATE TABLE IF NOT EXISTS chat_unmet (id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, kind TEXT NOT NULL, wanted TEXT NOT NULL, language TEXT NOT NULL, app_version TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS chat_unmet_day ON chat_unmet (day);
