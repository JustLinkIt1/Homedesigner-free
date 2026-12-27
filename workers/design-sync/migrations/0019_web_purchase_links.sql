-- Web purchases made before sign-in ("pay first, sign in after").
-- The paying browser owns a random RevenueCat customer id, web:<32 hex>, and
-- keeps Pro by it. This table only remembers which account claimed an id, so
-- Pro follows the account to Android and other browsers. The purchase itself
-- stays in RevenueCat and is asked for live on every Pro check.
-- had_pro = 1: the account already owned Pro when it claimed the purchase
-- (a likely second payment, for the refund list).
-- Way back: deploy the previous worker version and LEAVE this table (the old
-- worker ignores it, and the new one works with or without it). Dropping it
-- forgets which account owns which purchase.
CREATE TABLE IF NOT EXISTS web_purchase_links (
  web_customer_id TEXT PRIMARY KEY,
  account_subject TEXT NOT NULL,
  linked_at INTEGER NOT NULL,
  last_verified_at INTEGER NOT NULL,
  had_pro INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_web_purchase_links_account
  ON web_purchase_links(account_subject, linked_at);
