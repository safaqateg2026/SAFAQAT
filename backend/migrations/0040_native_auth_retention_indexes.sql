CREATE INDEX subscriber_native_pending_retention
    ON subscriber_native_account(created_at) WHERE account_state = 'pending_email';

CREATE INDEX subscriber_native_challenge_consumed_retention
    ON subscriber_native_challenge(consumed_at) WHERE consumed_at IS NOT NULL;

CREATE INDEX subscriber_native_session_expiry_retention
    ON subscriber_native_session(expires_at);

CREATE INDEX subscriber_native_session_revoked_retention
    ON subscriber_native_session(revoked_at) WHERE revoked_at IS NOT NULL;

CREATE INDEX subscriber_auth_rate_limit_retention
    ON subscriber_auth_rate_limit(window_start);
