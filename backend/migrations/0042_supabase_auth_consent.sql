-- DEMO account-only policy acknowledgement. Store only Supabase's opaque user
-- identifier, the two presented draft versions, and acceptance time; no email
-- or password is duplicated in D1.
CREATE TABLE subscriber_supabase_policy_acceptance (
    id TEXT PRIMARY KEY NOT NULL,
    supabase_user_id TEXT NOT NULL CHECK (length(supabase_user_id) BETWEEN 1 AND 128),
    terms_version TEXT NOT NULL CHECK (length(terms_version) BETWEEN 1 AND 100),
    privacy_version TEXT NOT NULL CHECK (length(privacy_version) BETWEEN 1 AND 100),
    age_eligible INTEGER NOT NULL CHECK (age_eligible = 1),
    accepted_at INTEGER NOT NULL CHECK (accepted_at >= 0),
    UNIQUE (supabase_user_id, terms_version, privacy_version)
) STRICT;

CREATE INDEX subscriber_supabase_policy_acceptance_user_time
    ON subscriber_supabase_policy_acceptance(supabase_user_id, accepted_at);
