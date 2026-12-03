ALTER TABLE subscriber_google_registration_submission
ADD COLUMN account_only INTEGER NOT NULL DEFAULT 0
    CHECK (account_only IN (0, 1) AND (account_only = 0 OR auth_method = 'google'));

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
        AND (value IN ('terms', 'privacy') OR NOT EXISTS (
            SELECT 1 FROM subscriber_google_registration_submission AS submission
            JOIN subscriber_google_identity AS identity
              ON identity.subject = submission.subject AND identity.subscriber_id = NEW.id
            JOIN subscriber_email_authorized_phone AS contact
              ON contact.subscriber_id = NEW.id AND contact.phone = submission.phone
              AND contact.authorized_at = submission.phone_authorized_at
            JOIN subscriber_policy_acceptance AS terms
              ON terms.subscriber_id = NEW.id AND terms.policy = 'terms'
              AND terms.version = json_extract(submission.policy_versions, '$.terms')
            JOIN subscriber_policy_acceptance AS privacy
              ON privacy.subscriber_id = NEW.id AND privacy.policy = 'privacy'
              AND privacy.version = json_extract(submission.policy_versions, '$.privacy')
            WHERE submission.account_only = 1
              AND lower(submission.email) = lower(NEW.email) AND submission.phone = NEW.phone
              AND NEW.email_verified_at = submission.phone_authorized_at
              AND NEW.phone_verified_at = submission.phone_authorized_at
        ))
    );
END;
