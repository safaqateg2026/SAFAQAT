-- A staging/test input ledger. No user-facing route or production source writes to it.
CREATE TABLE subscriber_membership_progress_event (
    subscriber_id TEXT NOT NULL REFERENCES subscriber(id),
    source_id TEXT NOT NULL CHECK (length(source_id) BETWEEN 1 AND 128),
    amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 9007199254740991),
    recorded_at INTEGER NOT NULL CHECK (recorded_at >= 0),
    PRIMARY KEY (subscriber_id, source_id)
) STRICT;

CREATE TABLE subscriber_membership_upgrade (
    subscriber_id TEXT NOT NULL REFERENCES subscriber(id),
    level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
    eligible_progress INTEGER NOT NULL CHECK (eligible_progress BETWEEN 1 AND 9007199254740991),
    upgraded_at INTEGER NOT NULL CHECK (upgraded_at >= 0),
    PRIMARY KEY (subscriber_id, level)
) STRICT;

CREATE TRIGGER membership_progress_requires_active_subscriber
BEFORE INSERT ON subscriber_membership_progress_event
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber WHERE id = NEW.subscriber_id AND state = 'active'
)
BEGIN
    SELECT RAISE(ABORT, 'membership progression requires an active subscriber');
END;

CREATE TRIGGER membership_progress_limit
BEFORE INSERT ON subscriber_membership_progress_event
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber_membership_progress_event
    WHERE subscriber_id = NEW.subscriber_id AND source_id = NEW.source_id
) AND NEW.amount > 9007199254740991 - COALESCE((
    SELECT SUM(amount) FROM subscriber_membership_progress_event WHERE subscriber_id = NEW.subscriber_id
), 0)
BEGIN
    SELECT RAISE(ABORT, 'membership progress exceeds safe integer range');
END;

CREATE TRIGGER membership_progress_no_update
BEFORE UPDATE ON subscriber_membership_progress_event
BEGIN
    SELECT RAISE(ABORT, 'membership progress events are immutable');
END;

CREATE TRIGGER membership_progress_no_delete
BEFORE DELETE ON subscriber_membership_progress_event
BEGIN
    SELECT RAISE(ABORT, 'membership progress events are immutable');
END;

CREATE TRIGGER membership_upgrade_no_update
BEFORE UPDATE ON subscriber_membership_upgrade
BEGIN
    SELECT RAISE(ABORT, 'membership upgrade history is immutable');
END;

CREATE TRIGGER membership_upgrade_no_delete
BEFORE DELETE ON subscriber_membership_upgrade
BEGIN
    SELECT RAISE(ABORT, 'membership upgrade history is immutable');
END;

-- Draft definitions have no subscriber-facing reader or runtime policy evaluator.
CREATE TABLE membership_benefit_draft (
    role TEXT NOT NULL CHECK (role IN ('consumer','retailer','supplier','sales_representative','factory','courier')),
    level INTEGER NOT NULL CHECK (level BETWEEN 0 AND 4),
    benefit_key TEXT NOT NULL CHECK (length(benefit_key) BETWEEN 1 AND 80),
    proposal TEXT NOT NULL CHECK (length(trim(proposal)) BETWEEN 1 AND 4000),
    updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
    PRIMARY KEY (role, level, benefit_key)
) STRICT;
