ALTER TABLE subscriber_google_flow ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'google'
  CHECK (auth_method IN ('google', 'email'));

CREATE TABLE subscriber_email_identity (
  subject TEXT PRIMARY KEY NOT NULL,
  subscriber_id TEXT NOT NULL UNIQUE REFERENCES subscriber(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  verified_at INTEGER NOT NULL
) STRICT;

CREATE TABLE subscriber_email_registration_challenge (
  browser_digest TEXT PRIMARY KEY NOT NULL,
  id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('consumer', 'merchant', 'supplier', 'courier', 'sales_representative', 'factory')),
  code_digest TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  sent_at INTEGER,
  consumed_at INTEGER
) STRICT;

CREATE INDEX subscriber_email_registration_challenge_expiry
  ON subscriber_email_registration_challenge(expires_at);

ALTER TABLE subscriber_google_registration_submission ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'google'
  CHECK (auth_method IN ('google', 'email'));
