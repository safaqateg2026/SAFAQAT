CREATE TABLE subscriber_auth_rate_limit_replacement (
    action TEXT NOT NULL CHECK (action IN ('challenge_issue', 'challenge_verify', 'account_recovery', 'account_deletion', 'confirmation_resend')),
    subject_digest TEXT NOT NULL
        CHECK (length(subject_digest) = 64 AND subject_digest NOT GLOB '*[^0-9a-f]*'),
    window_start INTEGER NOT NULL CHECK (window_start >= 0),
    attempts INTEGER NOT NULL CHECK (attempts > 0),
    PRIMARY KEY (action, subject_digest)
) STRICT;

INSERT INTO subscriber_auth_rate_limit_replacement (action, subject_digest, window_start, attempts)
SELECT action, subject_digest, window_start, attempts FROM subscriber_auth_rate_limit;

DROP TABLE subscriber_auth_rate_limit;
ALTER TABLE subscriber_auth_rate_limit_replacement RENAME TO subscriber_auth_rate_limit;
CREATE INDEX IF NOT EXISTS subscriber_auth_rate_limit_retention
    ON subscriber_auth_rate_limit(window_start);
