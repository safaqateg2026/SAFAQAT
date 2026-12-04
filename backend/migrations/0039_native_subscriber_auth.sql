-- Native subscriber credentials and sessions. Existing subscriber and owner
-- records remain intact; legacy verified email/Google identities receive a
-- password-setup path and are linked only after mailbox re-verification.
CREATE TABLE subscriber_native_account (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    full_name TEXT NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 120),
    password_hash TEXT,
    account_state TEXT NOT NULL CHECK (account_state IN (
        'pending_email', 'migration_pending', 'active', 'suspended', 'deletion_requested'
    )),
    preferred_role TEXT NOT NULL CHECK (preferred_role IN (
        'consumer', 'merchant', 'supplier', 'courier', 'sales_representative', 'factory'
    )),
    subscriber_id TEXT UNIQUE REFERENCES subscriber(id) ON DELETE SET NULL,
    terms_version TEXT CHECK (terms_version IS NULL OR length(terms_version) BETWEEN 1 AND 100),
    privacy_version TEXT CHECK (privacy_version IS NULL OR length(privacy_version) BETWEEN 1 AND 100),
    age_eligible INTEGER NOT NULL DEFAULT 0 CHECK (age_eligible IN (0, 1)),
    accepted_at INTEGER CHECK (accepted_at >= 0),
    email_verified_at INTEGER CHECK (email_verified_at >= 0),
    created_at INTEGER NOT NULL CHECK (created_at >= 0),
    password_changed_at INTEGER CHECK (password_changed_at >= 0),
    CHECK (
        (account_state = 'migration_pending' AND password_hash IS NULL AND email_verified_at IS NULL
            AND terms_version IS NULL AND privacy_version IS NULL AND accepted_at IS NULL)
        OR (account_state IN ('pending_email', 'active', 'suspended', 'deletion_requested')
            AND terms_version IS NOT NULL AND privacy_version IS NOT NULL AND accepted_at IS NOT NULL)
    ),
    CHECK (account_state = 'migration_pending' OR age_eligible = 1),
    CHECK (
        (account_state = 'pending_email' AND password_hash IS NOT NULL AND email_verified_at IS NULL)
        OR (account_state = 'migration_pending' AND password_hash IS NULL AND email_verified_at IS NULL)
        OR (account_state = 'active' AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL)
        OR (account_state = 'suspended' AND password_hash IS NOT NULL)
        OR (account_state = 'deletion_requested' AND password_hash IS NULL)
    )
) STRICT;

CREATE TABLE subscriber_native_challenge (
    id TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES subscriber_native_account(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('confirm_email', 'password_reset', 'migration', 'delete_account')),
    token_digest TEXT NOT NULL UNIQUE CHECK (length(token_digest) = 64 AND token_digest NOT GLOB '*[^0-9a-f]*'),
    created_at INTEGER NOT NULL CHECK (created_at >= 0),
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
    consumed_at INTEGER CHECK (consumed_at >= created_at AND consumed_at < expires_at),
    consumed_nonce TEXT,
    CHECK ((consumed_at IS NULL AND consumed_nonce IS NULL)
        OR (consumed_at IS NOT NULL AND consumed_nonce IS NOT NULL))
) STRICT;

CREATE INDEX subscriber_native_challenge_account_purpose
    ON subscriber_native_challenge(account_id, purpose, expires_at);
CREATE INDEX subscriber_native_challenge_expiry
    ON subscriber_native_challenge(expires_at);

CREATE TABLE subscriber_native_session (
    token_digest TEXT PRIMARY KEY NOT NULL CHECK (length(token_digest) = 64 AND token_digest NOT GLOB '*[^0-9a-f]*'),
    account_id TEXT NOT NULL REFERENCES subscriber_native_account(id) ON DELETE CASCADE,
    issued_at INTEGER NOT NULL CHECK (issued_at >= 0),
    last_seen_at INTEGER NOT NULL CHECK (last_seen_at >= issued_at AND last_seen_at < expires_at),
    expires_at INTEGER NOT NULL CHECK (expires_at > issued_at),
    revoked_at INTEGER CHECK (revoked_at >= issued_at)
) STRICT;

CREATE INDEX subscriber_native_session_account_expiry
    ON subscriber_native_session(account_id, expires_at, revoked_at);

-- Existing verified subscriber identities are imported without a password.
-- A time-limited emailed migration link is required before a new password is set.
WITH identity_candidates AS (
    SELECT s.id AS subscriber_id, lower(i.email) AS email, s.full_name,
           COALESCE(r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END) AS role
    FROM subscriber_email_identity AS i
    JOIN subscriber AS s ON s.id = i.subscriber_id
    LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
    UNION ALL
    SELECT s.id, lower(g.email), s.full_name,
           COALESCE(g.account_role, r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END)
    FROM subscriber_google_registration_submission AS g
    JOIN subscriber_google_identity AS i ON i.subject = g.subject
    JOIN subscriber AS s ON s.id = i.subscriber_id
    LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
    WHERE g.email IS NOT NULL
), distinct_identities AS (
    SELECT email, subscriber_id, max(full_name) AS full_name, max(role) AS role
    FROM identity_candidates
    GROUP BY email, subscriber_id
), unique_accounts AS (
    SELECT email, min(subscriber_id) AS subscriber_id,
           min(full_name) AS full_name, min(role) AS role
    FROM distinct_identities
    GROUP BY email
    HAVING count(*) = 1
)
INSERT INTO subscriber_native_account (
    id, email, full_name, password_hash, account_state, preferred_role,
    subscriber_id, terms_version, privacy_version, accepted_at, email_verified_at, created_at
)
SELECT lower(hex(randomblob(16))), email, full_name, NULL, 'migration_pending', role,
       subscriber_id, NULL, NULL, NULL, NULL, unixepoch()
FROM unique_accounts
WHERE length(trim(email)) BETWEEN 3 AND 254
  AND role IN ('consumer', 'merchant', 'supplier', 'courier', 'sales_representative', 'factory')
ON CONFLICT(email) DO NOTHING;
