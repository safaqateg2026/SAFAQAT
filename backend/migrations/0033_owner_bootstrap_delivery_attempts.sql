CREATE TABLE administrator_owner_bootstrap_delivery_attempt (
  delivery_id TEXT PRIMARY KEY NOT NULL CHECK (length(delivery_id) = 32 AND delivery_id NOT GLOB '*[^0-9a-f]*'),
  bootstrap_id TEXT NOT NULL CHECK (bootstrap_id = '000000'),
  requested_at INTEGER NOT NULL CHECK (requested_at >= 0),
  completed_at INTEGER CHECK (completed_at IS NULL OR completed_at >= requested_at),
  outcome TEXT NOT NULL CHECK (outcome IN ('pending', 'smtp_accepted', 'failed')),
  failure_stage TEXT CHECK (failure_stage IS NULL OR failure_stage = 'smtp_delivery'),
  CHECK ((outcome = 'pending' AND completed_at IS NULL AND failure_stage IS NULL)
    OR (outcome = 'smtp_accepted' AND completed_at IS NOT NULL AND failure_stage IS NULL)
    OR (outcome = 'failed' AND completed_at IS NOT NULL AND failure_stage = 'smtp_delivery'))
) STRICT;

CREATE INDEX administrator_owner_bootstrap_delivery_recent
  ON administrator_owner_bootstrap_delivery_attempt(requested_at DESC);
