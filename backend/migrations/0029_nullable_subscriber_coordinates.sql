CREATE TABLE subscriber_location_migration_backup (
    subscriber_id TEXT PRIMARY KEY NOT NULL,
    latitude REAL,
    longitude REAL
) STRICT;

INSERT INTO subscriber_location_migration_backup(subscriber_id, latitude, longitude)
SELECT id, latitude, longitude FROM subscriber;

ALTER TABLE subscriber DROP COLUMN latitude;
ALTER TABLE subscriber DROP COLUMN longitude;

ALTER TABLE subscriber ADD COLUMN latitude REAL CHECK (latitude BETWEEN -90 AND 90);
ALTER TABLE subscriber ADD COLUMN longitude REAL CHECK (longitude BETWEEN -180 AND 180);

UPDATE subscriber
SET latitude = (
      SELECT latitude FROM subscriber_location_migration_backup
      WHERE subscriber_id = subscriber.id
    ),
    longitude = (
      SELECT longitude FROM subscriber_location_migration_backup
      WHERE subscriber_id = subscriber.id
    );

DROP TABLE subscriber_location_migration_backup;

CREATE TRIGGER subscriber_coordinates_paired_insert
BEFORE INSERT ON subscriber
WHEN (NEW.latitude IS NULL) <> (NEW.longitude IS NULL)
BEGIN
    SELECT RAISE(ABORT, 'coordinates must be supplied as a pair');
END;

CREATE TRIGGER subscriber_coordinates_paired_update
BEFORE UPDATE OF latitude, longitude ON subscriber
WHEN (NEW.latitude IS NULL) <> (NEW.longitude IS NULL)
BEGIN
    SELECT RAISE(ABORT, 'coordinates must be supplied as a pair');
END;

DROP TRIGGER subscriber_activation_requires_review_and_policies;

CREATE TRIGGER subscriber_activation_requires_review_and_policies
BEFORE UPDATE OF state ON subscriber
WHEN NEW.state = 'active' AND OLD.state <> 'active'
BEGIN
    SELECT RAISE(ABORT, 'required policy acceptances are missing')
    WHERE EXISTS (
        SELECT value FROM json_each('["terms","privacy","commission","sales_purchase","delivery"]')
        WHERE (value NOT IN ('sales_purchase', 'delivery')
            OR (value = 'sales_purchase' AND NEW.role <> 'courier')
            OR (value = 'delivery' AND NEW.role IN ('consumer', 'courier')))
        AND NOT EXISTS (SELECT 1 FROM subscriber_policy_acceptance
            WHERE subscriber_id = NEW.id AND policy = value)
    );

    SELECT RAISE(ABORT, 'role requires document review before activation')
    WHERE NEW.role IN ('supplier', 'courier')
      AND (SELECT decision FROM subscriber_verification_review
           WHERE subscriber_id = NEW.id ORDER BY reviewed_at DESC LIMIT 1) IS NOT 'approved';
END;

ALTER TABLE subscriber_google_registration_submission
ADD COLUMN subscriber_id TEXT REFERENCES subscriber(id);

CREATE UNIQUE INDEX subscriber_google_submission_subscriber
ON subscriber_google_registration_submission(subscriber_id)
WHERE subscriber_id IS NOT NULL;

CREATE TABLE administrator_reactivation_event (
    id TEXT PRIMARY KEY NOT NULL,
    access_event_id TEXT NOT NULL UNIQUE REFERENCES administrator_access_event(id),
    administrator_id TEXT NOT NULL,
    subscriber_id TEXT NOT NULL REFERENCES subscriber(id),
    occurred_at INTEGER NOT NULL
) STRICT;

CREATE INDEX administrator_reactivation_by_subscriber
ON administrator_reactivation_event(subscriber_id, occurred_at);

CREATE TABLE subscriber_reactivation (
    event_id TEXT PRIMARY KEY NOT NULL REFERENCES administrator_reactivation_event(id),
    subscriber_id TEXT NOT NULL REFERENCES subscriber(id),
    suspension_event_id TEXT NOT NULL REFERENCES administrator_access_event(id),
    reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
    reactivated_at INTEGER NOT NULL
) STRICT;
