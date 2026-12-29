-- The free design chat on the website (29 Dec 2026). One row per message, so a
-- visitor's free messages and the day's spending can be counted.
-- Never the words, the plan, an address or an account: `visitor` is the web
-- app's own random browser id (hd_visitors.install).
--   cost_usd  the most the message can cost while it runs, then what it cost
--   outcome   running | ok | failed (a failed message is not taken off the free ones)
--   kind      home | kitchen | change | answer (NULL until known)
CREATE TABLE design_chat (
  id INTEGER PRIMARY KEY,
  visitor TEXT NOT NULL CHECK(length(visitor) = 36),
  day INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  cost_usd REAL NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'running' CHECK(outcome IN ('running', 'ok', 'failed')),
  kind TEXT CHECK(kind IS NULL OR length(kind) <= 12),
  input_tokens INTEGER,
  output_tokens INTEGER
);
CREATE INDEX design_chat_visitor ON design_chat (visitor);
CREATE INDEX design_chat_day ON design_chat (day);
-- Undo: DROP TABLE design_chat;
