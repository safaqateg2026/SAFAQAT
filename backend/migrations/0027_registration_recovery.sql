ALTER TABLE subscriber_google_flow ADD COLUMN draft_role TEXT
    CHECK (draft_role IN ('merchant', 'supplier', 'courier', 'consumer', 'sales_representative', 'factory'));
ALTER TABLE subscriber_email_phone_challenge ADD COLUMN link_digest TEXT;
ALTER TABLE subscriber_email_phone_challenge ADD COLUMN challenge_role TEXT;
UPDATE subscriber_email_phone_challenge SET challenge_role = (
    SELECT registration_role FROM subscriber_google_flow WHERE browser_digest = flow_digest
);
CREATE UNIQUE INDEX subscriber_email_phone_link ON subscriber_email_phone_challenge(link_digest);

CREATE TABLE subscriber_registration_draft (
    subject TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    fields TEXT NOT NULL CHECK (json_valid(fields)),
    step INTEGER NOT NULL CHECK (step BETWEEN 1 AND 7),
    revision INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (subject, email, role)
) STRICT;

CREATE TABLE subscriber_pending_email_phone (
    subject TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    authorized_at INTEGER NOT NULL,
    PRIMARY KEY (subject, email)
) STRICT;

INSERT OR IGNORE INTO subscriber_pending_email_phone(subject, email, phone, authorized_at)
SELECT flow.verified_subject, lower(flow.verified_email), challenge.phone, challenge.consumed_at
FROM subscriber_email_phone_challenge AS challenge
JOIN subscriber_google_flow AS flow ON flow.browser_digest = challenge.flow_digest
WHERE challenge.subscriber_id IS NULL AND challenge.consumed_at IS NOT NULL
  AND flow.verified_subject IS NOT NULL AND flow.verified_email IS NOT NULL
ORDER BY challenge.consumed_at DESC;

CREATE TRIGGER subscriber_pending_email_phone_apply
AFTER UPDATE OF consumed_at ON subscriber_email_phone_challenge
WHEN OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL AND NEW.subscriber_id IS NULL
BEGIN
    INSERT INTO subscriber_pending_email_phone(subject, email, phone, authorized_at)
    SELECT verified_subject, lower(verified_email), NEW.phone, NEW.consumed_at
    FROM subscriber_google_flow WHERE browser_digest = NEW.flow_digest AND verified_subject IS NOT NULL
    ON CONFLICT(subject, email) DO UPDATE SET phone = excluded.phone, authorized_at = excluded.authorized_at;
END;
