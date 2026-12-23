-- App Store purchases for the iOS app: the twin of play_purchases (0003).
-- Keyed by the ORIGINAL transaction id, which stays the same across a
-- subscription's renewals and across restores on new devices.
CREATE TABLE IF NOT EXISTS apple_purchases (
  original_transaction_id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  purchased_at INTEGER,
  expires_at INTEGER,
  environment TEXT,
  account_subject TEXT,
  linked_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  last_verified_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_apple_purchases_account_status
  ON apple_purchases(account_subject, status);
