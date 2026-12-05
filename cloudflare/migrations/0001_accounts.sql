PRAGMA foreign_keys = ON;
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
  profile TEXT NOT NULL, library TEXT, revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE sessions (digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE INDEX session_owner ON sessions(account_id);
CREATE INDEX session_expiry ON sessions(expires);
