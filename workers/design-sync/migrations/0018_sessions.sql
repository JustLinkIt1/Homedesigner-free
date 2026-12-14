-- iPhone sign-in sessions (src/session.ts).
-- A session token issued before `not_before` (seconds) is refused: written on
-- sign-out everywhere and on account deletion, so a copied token dies with it.
CREATE TABLE IF NOT EXISTS session_floor (
  subject TEXT PRIMARY KEY,
  not_before INTEGER NOT NULL
);

-- Apple's refresh token for each Sign in with Apple account, kept only so the
-- token can be revoked with Apple when the account is deleted.
CREATE TABLE IF NOT EXISTS apple_sign_in (
  subject TEXT PRIMARY KEY,
  refresh_token TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
