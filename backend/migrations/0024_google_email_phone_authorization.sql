ALTER TABLE subscriber_google_flow ADD COLUMN email_authorized_phone TEXT;

CREATE TABLE subscriber_email_phone_challenge (
    subject_digest TEXT PRIMARY KEY NOT NULL,
    id TEXT NOT NULL UNIQUE,
    flow_digest TEXT NOT NULL,
    subscriber_id TEXT REFERENCES subscriber(id) ON DELETE CASCADE,
    phone TEXT NOT NULL CHECK (
        substr(phone, 1, 5) IN ('+2010', '+2011', '+2012', '+2015')
        AND length(phone) = 13 AND substr(phone, 2) NOT GLOB '*[^0-9]*'
    ),
    code_digest TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    resend_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    sent_at INTEGER,
    consumed_at INTEGER
) STRICT;

CREATE INDEX subscriber_email_phone_challenge_expiry
    ON subscriber_email_phone_challenge(expires_at);

CREATE TABLE subscriber_email_authorized_phone (
    subscriber_id TEXT PRIMARY KEY NOT NULL REFERENCES subscriber(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    authorized_at INTEGER NOT NULL
) STRICT;

CREATE TABLE subscriber_email_phone_history (
    id INTEGER PRIMARY KEY,
    subscriber_id TEXT NOT NULL REFERENCES subscriber(id) ON DELETE CASCADE,
    previous_phone TEXT NOT NULL,
    replaced_at INTEGER NOT NULL
) STRICT;

CREATE INDEX subscriber_email_phone_history_account
    ON subscriber_email_phone_history(subscriber_id, replaced_at);

CREATE TRIGGER subscriber_email_phone_apply
AFTER UPDATE OF consumed_at ON subscriber_email_phone_challenge
WHEN OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL
BEGIN
    UPDATE subscriber_google_flow SET email_authorized_phone = NEW.phone
    WHERE browser_digest = NEW.flow_digest AND NEW.subscriber_id IS NULL;

    INSERT INTO subscriber_email_phone_history(subscriber_id, previous_phone, replaced_at)
    SELECT subscriber.id, coalesce(contact.phone, subscriber.phone), NEW.consumed_at
    FROM subscriber
    LEFT JOIN subscriber_email_authorized_phone AS contact ON contact.subscriber_id = subscriber.id
    WHERE subscriber.id = NEW.subscriber_id AND coalesce(contact.phone, subscriber.phone) <> NEW.phone;

    INSERT INTO subscriber_email_authorized_phone(subscriber_id, phone, authorized_at)
    SELECT NEW.subscriber_id, NEW.phone, NEW.consumed_at WHERE NEW.subscriber_id IS NOT NULL
    ON CONFLICT (subscriber_id) DO UPDATE SET phone = excluded.phone, authorized_at = excluded.authorized_at;
END;
