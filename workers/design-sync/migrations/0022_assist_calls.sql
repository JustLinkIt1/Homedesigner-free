-- The AI bar (1 Jan 2027). One row per message, for two rules: a message whose
-- edits the app had to refuse gets one second go out of what its first answer
-- left of the budget, and an account gets only so many messages a day for
-- nothing (questions back, refusals, failures). Never the words or the plan.
--   id        the point ledger's key for the message
--   free      1 when the points were given back
--   again     1 when the second go has been used
-- Rows are removed after two days and with the account.
CREATE TABLE assist_calls (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  day INTEGER NOT NULL,
  cost_usd REAL NOT NULL,
  free INTEGER NOT NULL DEFAULT 0,
  again INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX assist_calls_subject_day ON assist_calls (subject, day);
-- Undo: DROP TABLE assist_calls;
