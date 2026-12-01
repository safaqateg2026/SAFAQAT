CREATE TABLE administrator_owner_mfa_state (
  administrator_id TEXT PRIMARY KEY NOT NULL REFERENCES administrator_owner(administrator_id),
  rotation_required INTEGER NOT NULL DEFAULT 1 CHECK (rotation_required IN (0, 1)),
  pending_secret_ciphertext TEXT,
  pending_secret_iv TEXT CHECK (pending_secret_iv IS NULL OR length(pending_secret_iv) = 24),
  pending_secret_salt TEXT CHECK (pending_secret_salt IS NULL OR length(pending_secret_salt) = 32),
  pending_started_at INTEGER CHECK (pending_started_at IS NULL OR pending_started_at >= 0),
  pending_expires_at INTEGER CHECK (pending_expires_at IS NULL OR pending_expires_at > pending_started_at),
  rotated_at INTEGER CHECK (rotated_at IS NULL OR rotated_at >= 0),
  CHECK ((pending_secret_ciphertext IS NULL AND pending_secret_iv IS NULL AND pending_secret_salt IS NULL
      AND pending_started_at IS NULL AND pending_expires_at IS NULL)
    OR (pending_secret_ciphertext IS NOT NULL AND length(pending_secret_ciphertext) >= 32
      AND pending_secret_iv IS NOT NULL AND pending_secret_salt IS NOT NULL
      AND pending_started_at IS NOT NULL AND pending_expires_at IS NOT NULL)),
  CHECK ((rotation_required = 1 AND rotated_at IS NULL)
    OR (rotation_required = 0 AND rotated_at IS NOT NULL AND pending_secret_ciphertext IS NULL
      AND pending_secret_iv IS NULL AND pending_secret_salt IS NULL
      AND pending_started_at IS NULL AND pending_expires_at IS NULL))
) STRICT;

INSERT INTO administrator_owner_mfa_state(administrator_id, rotation_required)
SELECT administrator_id, 1 FROM administrator_owner WHERE 1
ON CONFLICT(administrator_id) DO NOTHING;

CREATE TABLE administrator_owner_security_audit (
  id TEXT PRIMARY KEY NOT NULL,
  administrator_id TEXT NOT NULL REFERENCES administrator_owner(administrator_id),
  action TEXT NOT NULL CHECK (action IN ('mfa_rotation_started', 'mfa_rotation_completed')),
  occurred_at INTEGER NOT NULL CHECK (occurred_at >= 0),
  result TEXT NOT NULL CHECK (result = 'success')
) STRICT;

CREATE INDEX administrator_owner_security_audit_recent
  ON administrator_owner_security_audit(administrator_id, occurred_at DESC);
