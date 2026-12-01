CREATE TABLE administrator_owner (
  administrator_id TEXT PRIMARY KEY NOT NULL CHECK (administrator_id = '000000'),
  membership_number TEXT NOT NULL UNIQUE CHECK (membership_number = '000000'),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (lower(email) = 'safaqat.eg2026@gmail.com'),
  email_verified_at INTEGER NOT NULL CHECK (email_verified_at >= 0),
  mfa_secret_ciphertext TEXT NOT NULL CHECK (length(mfa_secret_ciphertext) >= 32),
  mfa_secret_iv TEXT NOT NULL CHECK (length(mfa_secret_iv) = 24),
  mfa_secret_salt TEXT NOT NULL CHECK (length(mfa_secret_salt) = 32),
  mfa_last_step INTEGER NOT NULL CHECK (mfa_last_step >= 0),
  smtp_test_enabled INTEGER NOT NULL DEFAULT 1 CHECK (smtp_test_enabled IN (0, 1)),
  smtp_test_expires_at INTEGER,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  CHECK ((smtp_test_enabled = 0 AND smtp_test_expires_at IS NULL)
    OR (smtp_test_enabled = 1 AND smtp_test_expires_at > created_at AND smtp_test_expires_at <= created_at + 3600))
) STRICT;

CREATE TABLE administrator_owner_bootstrap (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = '000000'),
  email TEXT NOT NULL COLLATE NOCASE CHECK (lower(email) = 'safaqat.eg2026@gmail.com'),
  membership_number TEXT NOT NULL CHECK (membership_number = '000000'),
  token_digest TEXT UNIQUE CHECK (token_digest IS NULL OR
    (length(token_digest) = 64 AND token_digest NOT GLOB '*[^0-9a-f]*')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL CHECK (expires_at = created_at + 600),
  claimed_at INTEGER CHECK (claimed_at IS NULL OR claimed_at >= created_at),
  mfa_secret_ciphertext TEXT,
  mfa_secret_iv TEXT,
  mfa_secret_salt TEXT,
  consumed_at INTEGER CHECK (consumed_at IS NULL OR consumed_at >= created_at),
  CHECK ((mfa_secret_ciphertext IS NULL AND mfa_secret_iv IS NULL AND mfa_secret_salt IS NULL)
    OR (mfa_secret_ciphertext IS NOT NULL AND mfa_secret_iv IS NOT NULL AND mfa_secret_salt IS NOT NULL)),
  CHECK (consumed_at IS NULL OR (token_digest IS NULL AND mfa_secret_ciphertext IS NULL
    AND mfa_secret_iv IS NULL AND mfa_secret_salt IS NULL))
) STRICT;

CREATE TABLE administrator_owner_login_challenge (
  id TEXT PRIMARY KEY NOT NULL,
  code_digest TEXT NOT NULL CHECK (length(code_digest) = 64 AND code_digest NOT GLOB '*[^0-9a-f]*'),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  expires_at INTEGER NOT NULL CHECK (expires_at = created_at + 120),
  consumed_at INTEGER CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at < expires_at))
) STRICT;

CREATE INDEX administrator_owner_login_expiry
  ON administrator_owner_login_challenge(expires_at);

CREATE TABLE administrator_owner_session (
  token_digest TEXT PRIMARY KEY NOT NULL CHECK (length(token_digest) = 64 AND token_digest NOT GLOB '*[^0-9a-f]*'),
  administrator_id TEXT NOT NULL REFERENCES administrator_owner(administrator_id),
  issued_at INTEGER NOT NULL CHECK (issued_at >= 0),
  mfa_verified_at INTEGER NOT NULL CHECK (mfa_verified_at = issued_at),
  expires_at INTEGER NOT NULL CHECK (expires_at > issued_at AND expires_at <= issued_at + 28800),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= issued_at)
) STRICT;

CREATE INDEX administrator_owner_session_expiry
  ON administrator_owner_session(administrator_id, expires_at, revoked_at);

CREATE TABLE administrator_owner_audit_event (
  id TEXT PRIMARY KEY NOT NULL,
  administrator_id TEXT NOT NULL REFERENCES administrator_owner(administrator_id),
  action TEXT NOT NULL CHECK (action IN ('bootstrap_completed', 'login_completed', 'logout', 'smtp_test')),
  result TEXT NOT NULL CHECK (result IN ('success', 'failure')),
  occurred_at INTEGER NOT NULL CHECK (occurred_at >= 0)
) STRICT;

CREATE TRIGGER administrator_owner_identity_immutable
BEFORE UPDATE OF administrator_id, membership_number, email, email_verified_at, created_at ON administrator_owner
BEGIN
  SELECT RAISE(ABORT, 'owner identity is immutable');
END;

CREATE TRIGGER administrator_owner_no_delete
BEFORE DELETE ON administrator_owner
BEGIN
  SELECT RAISE(ABORT, 'owner identity is permanent');
END;
