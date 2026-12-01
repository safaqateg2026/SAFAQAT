-- Preserve existing subscriber birth dates while allowing the two new basic
-- account types to omit a date that their simplified flow does not collect.
CREATE TABLE subscriber_birth_date_0030_backup (
    subscriber_id TEXT PRIMARY KEY NOT NULL,
    birth_date TEXT NOT NULL
) STRICT;

INSERT INTO subscriber_birth_date_0030_backup(subscriber_id, birth_date)
SELECT id, birth_date FROM subscriber;

ALTER TABLE subscriber DROP COLUMN birth_date;
ALTER TABLE subscriber ADD COLUMN birth_date TEXT CHECK (
    birth_date IS NULL OR birth_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
);

UPDATE subscriber
SET birth_date = (
    SELECT birth_date FROM subscriber_birth_date_0030_backup
    WHERE subscriber_id = subscriber.id
);

DROP TABLE subscriber_birth_date_0030_backup;

CREATE TABLE subscriber_registered_role (
    subscriber_id TEXT PRIMARY KEY NOT NULL REFERENCES subscriber(id),
    role TEXT NOT NULL CHECK (role IN (
        'consumer', 'merchant', 'supplier', 'courier',
        'sales_representative', 'factory'
    )),
    registered_at INTEGER NOT NULL CHECK (registered_at >= 0)
) STRICT;

INSERT INTO subscriber_registered_role(subscriber_id, role, registered_at)
SELECT id,
    CASE role WHEN 'retailer' THEN 'merchant' ELSE role END,
    created_at
FROM subscriber;

CREATE TRIGGER subscriber_registered_role_matches_account
BEFORE INSERT ON subscriber_registered_role
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber WHERE id = NEW.subscriber_id AND (
        (NEW.role = 'merchant' AND role = 'retailer') OR
        (NEW.role IN ('consumer', 'sales_representative', 'factory') AND role = 'consumer') OR
        (NEW.role = 'supplier' AND role = 'supplier') OR
        (NEW.role = 'courier' AND role = 'courier')
    )
)
BEGIN
    SELECT RAISE(ABORT, 'registered role does not match account permissions');
END;

CREATE TRIGGER subscriber_registered_role_immutable
BEFORE UPDATE ON subscriber_registered_role
BEGIN
    SELECT RAISE(ABORT, 'registered role is immutable');
END;

CREATE TRIGGER subscriber_registered_role_no_delete
BEFORE DELETE ON subscriber_registered_role
BEGIN
    SELECT RAISE(ABORT, 'registered role is retained with the subscriber');
END;

CREATE TABLE subscriber_factory_profile (
    subscriber_id TEXT PRIMARY KEY NOT NULL REFERENCES subscriber_registered_role(subscriber_id),
    business_name TEXT NOT NULL CHECK (length(trim(business_name)) BETWEEN 1 AND 150),
    premises_address TEXT NOT NULL CHECK (length(trim(premises_address)) BETWEEN 1 AND 300)
) STRICT;

CREATE TRIGGER subscriber_factory_profile_role
BEFORE INSERT ON subscriber_factory_profile
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber_registered_role
    WHERE subscriber_id = NEW.subscriber_id AND role = 'factory'
)
BEGIN
    SELECT RAISE(ABORT, 'factory profile requires a factory account');
END;

CREATE TRIGGER subscriber_factory_profile_immutable
BEFORE UPDATE ON subscriber_factory_profile
BEGIN
    SELECT RAISE(ABORT, 'factory registration profile is immutable');
END;

ALTER TABLE subscriber_google_registration_submission
ADD COLUMN account_role TEXT CHECK (account_role IN (
    'consumer', 'merchant', 'supplier', 'courier',
    'sales_representative', 'factory'
));

UPDATE subscriber_google_registration_submission
SET account_role = CASE role WHEN 'merchant' THEN 'merchant' ELSE 'consumer' END;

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
END;

DROP TRIGGER consumer_retailer_favorite_insert_role;

CREATE TRIGGER consumer_retailer_favorite_insert_role
BEFORE INSERT ON consumer_retailer_favorite
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber AS account
    JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
    WHERE account.id = NEW.consumer_id AND account.role = 'consumer'
      AND registered.role = 'consumer' AND account.state = 'active'
) OR NOT EXISTS (
    SELECT 1 FROM subscriber WHERE id = NEW.retailer_id AND state = 'active'
)
BEGIN
    SELECT RAISE(ABORT, 'favorites require an active consumer and retailer');
END;

-- Basic accounts are active immediately, while service access keeps its
-- existing role and post-registration verification requirements.
DROP TRIGGER subscriber_coverage_role;
CREATE TRIGGER subscriber_coverage_role
BEFORE INSERT ON subscriber_coverage
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber AS account
    JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
    WHERE account.id = NEW.subscriber_id AND account.state = 'active' AND (
        (registered.role = 'merchant' AND account.role = 'retailer') OR
        (registered.role = 'supplier' AND account.role = 'supplier'
            AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
                WHERE review.subscriber_id = account.id AND review.decision = 'approved'
                  AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
                    WHERE latest.subscriber_id = account.id))) OR
        (registered.role = 'courier' AND account.role = 'courier'
            AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
                WHERE review.subscriber_id = account.id AND review.decision = 'approved'
                  AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
                    WHERE latest.subscriber_id = account.id)))
    )
)
BEGIN
    SELECT RAISE(ABORT, 'service verification required');
END;

DROP TRIGGER courier_presence_insert_guard;
CREATE TRIGGER courier_presence_insert_guard
BEFORE INSERT ON courier_marketplace_presence
WHEN NOT EXISTS (
    SELECT 1 FROM subscriber AS account
    JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
    JOIN subscriber_delivery AS delivery ON delivery.subscriber_id = account.id
    WHERE account.id = NEW.subscriber_id AND account.role = 'courier'
      AND registered.role = 'courier' AND account.state = 'active'
      AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
          WHERE review.subscriber_id = account.id AND review.decision = 'approved'
            AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
              WHERE latest.subscriber_id = account.id))
)
BEGIN
    SELECT RAISE(ABORT, 'courier_not_eligible');
END;

DROP TRIGGER courier_presence_update_guard;
CREATE TRIGGER courier_presence_update_guard
BEFORE UPDATE ON courier_marketplace_presence
WHEN NEW.subscriber_id <> OLD.subscriber_id
  OR NEW.updated_at < OLD.updated_at
  OR (NEW.available = 1 AND NOT EXISTS (
      SELECT 1 FROM subscriber AS account
      JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
      WHERE account.id = NEW.subscriber_id AND account.role = 'courier'
        AND registered.role = 'courier' AND account.state = 'active'
        AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
            WHERE review.subscriber_id = account.id AND review.decision = 'approved'
              AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
                WHERE latest.subscriber_id = account.id))))
BEGIN
    SELECT RAISE(ABORT, 'invalid_courier_presence');
END;

DROP TRIGGER delivery_request_insert_guard;
CREATE TRIGGER delivery_request_insert_guard
BEFORE INSERT ON delivery_request
WHEN NEW.state <> 'pending' OR NEW.courier_id IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM subscriber AS account
    JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
    WHERE account.id = NEW.requester_id AND account.state = 'active' AND (
        (account.role = 'consumer' AND registered.role = 'consumer') OR
        (account.role = 'retailer' AND registered.role = 'merchant') OR
        (account.role = 'supplier' AND registered.role = 'supplier' AND EXISTS (
            SELECT 1 FROM subscriber_verification_review AS review
            WHERE review.subscriber_id = account.id AND review.decision = 'approved'
              AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
                WHERE latest.subscriber_id = account.id)))
    )
)
BEGIN
    SELECT RAISE(ABORT, 'invalid_delivery_request');
END;

DROP TRIGGER delivery_assignment_guard;
CREATE TRIGGER delivery_assignment_guard
BEFORE UPDATE ON delivery_request
WHEN NEW.state = 'assigned' AND (
    NOT EXISTS (SELECT 1 FROM subscriber WHERE id = NEW.requester_id AND state = 'active') OR
    NOT EXISTS (SELECT 1 FROM delivery_request_location WHERE request_id = NEW.id) OR
    NOT EXISTS (
        SELECT 1 FROM subscriber AS account
        JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
        JOIN subscriber_delivery AS delivery ON delivery.subscriber_id = account.id
        JOIN courier_marketplace_presence AS presence ON presence.subscriber_id = account.id
        WHERE account.id = NEW.courier_id AND account.role = 'courier'
          AND registered.role = 'courier' AND account.state = 'active'
          AND delivery.vehicle_type = NEW.vehicle_type AND presence.available = 1
          AND presence.updated_at <= NEW.updated_at AND presence.expires_at > NEW.updated_at
          AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
              WHERE review.subscriber_id = account.id AND review.decision = 'approved'
                AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
                  WHERE latest.subscriber_id = account.id))
    )
)
BEGIN
    SELECT RAISE(ABORT, 'courier_not_eligible');
END;

DROP TRIGGER delivery_decline_guard;
CREATE TRIGGER delivery_decline_guard
BEFORE INSERT ON delivery_request_decline
WHEN NOT EXISTS (
    SELECT 1 FROM delivery_request AS request
    JOIN subscriber AS account ON account.id = NEW.courier_id
    JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
    JOIN subscriber_delivery AS delivery ON delivery.subscriber_id = account.id
    WHERE request.id = NEW.request_id AND request.state = 'pending'
      AND account.role = 'courier' AND registered.role = 'courier' AND account.state = 'active'
      AND delivery.vehicle_type = request.vehicle_type AND NEW.declined_at >= request.created_at
      AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
          WHERE review.subscriber_id = account.id AND review.decision = 'approved'
            AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
              WHERE latest.subscriber_id = account.id))
)
BEGIN
    SELECT RAISE(ABORT, 'invalid_delivery_decline');
END;

DROP VIEW marketplace_available_courier;
CREATE VIEW marketplace_available_courier AS
SELECT presence.subscriber_id, presence.latitude, presence.longitude,
       presence.updated_at, presence.expires_at
FROM courier_marketplace_presence AS presence
JOIN subscriber AS account ON account.id = presence.subscriber_id
JOIN subscriber_registered_role AS registered ON registered.subscriber_id = account.id
WHERE presence.available = 1 AND account.role = 'courier'
  AND registered.role = 'courier' AND account.state = 'active'
  AND presence.expires_at > unixepoch()
  AND EXISTS (SELECT 1 FROM subscriber_verification_review AS review
      WHERE review.subscriber_id = account.id AND review.decision = 'approved'
        AND review.reviewed_at = (SELECT MAX(latest.reviewed_at) FROM subscriber_verification_review AS latest
          WHERE latest.subscriber_id = account.id));
