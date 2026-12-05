ALTER TABLE accounts ADD COLUMN firebase_uid TEXT;
CREATE UNIQUE INDEX account_firebase_uid ON accounts(firebase_uid);
CREATE TABLE login_attempts (
  ticket TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  expires INTEGER NOT NULL,
  account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX login_attempt_expiry ON login_attempts(expires);
