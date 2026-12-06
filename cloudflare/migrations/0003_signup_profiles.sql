CREATE TABLE signup_profiles (
  firebase_uid TEXT PRIMARY KEY, profile TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE login_attempt_identities (
  ticket TEXT PRIMARY KEY REFERENCES login_attempts(ticket) ON DELETE CASCADE,
  email TEXT NOT NULL, method TEXT NOT NULL
);
CREATE INDEX signup_profiles_expiry ON signup_profiles(expires);
