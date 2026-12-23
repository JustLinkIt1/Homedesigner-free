-- Real token use of each metered Claude call (EXEC cycle 548), so the plan-chat
-- rollback line (median real cost per paid edit over $0.049, p90 over $0.07)
-- can be read after Workers Logs have expired. Same fields as the `ai_usage`
-- log line in index.ts (logAiUsage). Anonymous on purpose: no account, no
-- install id, no request or plan text.
-- cost_usd is computed at CLAUDE_MODEL list rates ($4 in / $20 out per million);
-- NULL when no reply came back. outcome: ok | failed | insufficient | key_reused.
-- created_at: milliseconds since epoch. Cost per paid edit: SUM(cost_usd) over all
-- rows (refunded calls still cost tokens) divided by COUNT where charged > 0.
-- Undo: DROP TABLE ai_usage;
CREATE TABLE IF NOT EXISTS ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, feature TEXT NOT NULL, input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, stop_reason TEXT, cost_usd REAL, outcome TEXT NOT NULL, charged INTEGER NOT NULL, refunded INTEGER NOT NULL, ops INTEGER NOT NULL, repair INTEGER NOT NULL, app_version TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ai_usage_feature_created ON ai_usage (feature, created_at);
