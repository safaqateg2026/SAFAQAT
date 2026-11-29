ALTER TABLE subscriber_google_flow ADD COLUMN registration_role TEXT
    CHECK (registration_role IN ('merchant', 'supplier', 'courier', 'consumer'));
