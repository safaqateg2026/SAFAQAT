CREATE TABLE subscriber_google_registration_submission (
    id TEXT PRIMARY KEY NOT NULL,
    subject TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    phone TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('consumer', 'merchant')),
    draft_revision INTEGER NOT NULL,
    confirmed_fields TEXT NOT NULL CHECK (json_valid(confirmed_fields)),
    policy_versions TEXT NOT NULL CHECK (json_valid(policy_versions)),
    phone_authorized_at INTEGER NOT NULL,
    accepted_at INTEGER NOT NULL
) STRICT;
