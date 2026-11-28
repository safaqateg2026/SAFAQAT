CREATE TABLE subscriber_google_identity (
    subject TEXT PRIMARY KEY NOT NULL,
    subscriber_id TEXT NOT NULL UNIQUE REFERENCES subscriber(id) ON DELETE CASCADE,
    linked_at INTEGER NOT NULL
) STRICT;

CREATE TABLE subscriber_google_flow (
    browser_digest TEXT PRIMARY KEY NOT NULL,
    state_digest TEXT NOT NULL,
    nonce TEXT NOT NULL,
    verifier TEXT,
    verified_subject TEXT,
    expires_at INTEGER NOT NULL,
    CHECK (verified_subject IS NULL OR verifier IS NULL)
) STRICT;

CREATE INDEX subscriber_google_flow_expiry ON subscriber_google_flow(expires_at);
