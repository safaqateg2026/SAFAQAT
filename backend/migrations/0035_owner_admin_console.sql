CREATE TABLE administrator_owner_admin_event (
  id TEXT PRIMARY KEY NOT NULL,
  administrator_id TEXT NOT NULL REFERENCES administrator_owner(administrator_id),
  action TEXT NOT NULL CHECK (action IN (
    'test_subscriber_list', 'test_subscriber_create', 'test_subscriber_state_change',
    'permission_list', 'permission_granted', 'permission_revoked', 'statistics_read',
    'security_logs_read', 'sessions_read', 'sessions_revoke_others', 'settings_read',
    'storage_read', 'catalog_read', 'company_create', 'company_update', 'company_archive',
    'category_create', 'category_update', 'category_archive', 'product_create',
    'product_update', 'product_archive'
  )),
  entity_type TEXT NOT NULL CHECK (entity_type IN (
    'system', 'test_subscriber', 'permission', 'session', 'company', 'category', 'product'
  )),
  entity_id TEXT,
  occurred_at INTEGER NOT NULL CHECK (occurred_at >= 0)
) STRICT;

CREATE INDEX administrator_owner_admin_event_recent
  ON administrator_owner_admin_event(administrator_id, occurred_at DESC, id);

-- This workspace is deliberately separate from subscriber and registration tables.
CREATE TABLE owner_admin_test_subscriber_fixture (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'fixture-*'),
  role TEXT NOT NULL CHECK (role IN ('consumer', 'merchant', 'supplier', 'courier', 'sales_representative', 'factory')),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 80),
  state TEXT NOT NULL CHECK (state IN ('active', 'suspended')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
) STRICT;

INSERT INTO owner_admin_test_subscriber_fixture(id, role, display_name, state, created_at, updated_at) VALUES
  ('fixture-consumer-01', 'consumer', 'Synthetic consumer fixture 01', 'active', unixepoch(), unixepoch()),
  ('fixture-merchant-01', 'merchant', 'Synthetic merchant fixture 01', 'active', unixepoch(), unixepoch()),
  ('fixture-courier-01', 'courier', 'Synthetic courier fixture 01', 'suspended', unixepoch(), unixepoch());

CREATE TABLE owner_admin_catalog_company (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'catalog-company-*'),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'archived')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
) STRICT;

CREATE TABLE owner_admin_catalog_category (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'catalog-category-*'),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'archived')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
) STRICT;

CREATE TABLE owner_admin_catalog_product (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'catalog-product-*'),
  company_id TEXT NOT NULL REFERENCES owner_admin_catalog_company(id),
  category_id TEXT NOT NULL REFERENCES owner_admin_catalog_category(id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 1200),
  unit_label TEXT NOT NULL CHECK (length(trim(unit_label)) BETWEEN 1 AND 40),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'archived')),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
) STRICT;

CREATE INDEX owner_admin_catalog_product_by_company
  ON owner_admin_catalog_product(company_id, state, id);
CREATE INDEX owner_admin_catalog_product_by_category
  ON owner_admin_catalog_product(category_id, state, id);
