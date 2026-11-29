CREATE TABLE subscriber_membership_identity (
    subscriber_id TEXT PRIMARY KEY NOT NULL REFERENCES subscriber(id),
    membership_number TEXT NOT NULL UNIQUE CHECK (
      length(membership_number) = 20 AND substr(membership_number, 1, 4) = 'SFQ-' AND
      substr(membership_number, 5) NOT GLOB '*[^0-9A-F]*'
    ),
    joined_at INTEGER NOT NULL CHECK (joined_at >= 0)
) STRICT;

-- Existing accounts have a recorded creation date, but no dedicated join timestamp.
INSERT INTO subscriber_membership_identity(subscriber_id, membership_number, joined_at)
SELECT id, 'SFQ-' || hex(randomblob(8)), created_at
FROM subscriber WHERE state IN ('active', 'suspended');

CREATE TRIGGER subscriber_membership_identity_on_activation
AFTER UPDATE OF state ON subscriber
WHEN NEW.state = 'active' AND OLD.state <> 'active'
BEGIN
    INSERT INTO subscriber_membership_identity(subscriber_id, membership_number, joined_at)
    VALUES (NEW.id, 'SFQ-' || hex(randomblob(8)), unixepoch())
    ON CONFLICT(subscriber_id) DO NOTHING;
END;

CREATE TRIGGER subscriber_membership_identity_on_insert
AFTER INSERT ON subscriber
WHEN NEW.state = 'active'
BEGIN
    INSERT INTO subscriber_membership_identity(subscriber_id, membership_number, joined_at)
    VALUES (NEW.id, 'SFQ-' || hex(randomblob(8)), unixepoch());
END;

CREATE TRIGGER subscriber_membership_identity_immutable
BEFORE UPDATE ON subscriber_membership_identity
BEGIN
    SELECT RAISE(ABORT, 'membership identity is immutable');
END;

CREATE TRIGGER subscriber_membership_identity_no_delete
BEFORE DELETE ON subscriber_membership_identity
BEGIN
    SELECT RAISE(ABORT, 'membership identity is immutable');
END;
