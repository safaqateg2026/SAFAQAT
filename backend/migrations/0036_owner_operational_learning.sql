CREATE TABLE owner_operational_learning_day (
  signal_key TEXT NOT NULL CHECK (signal_key IN ('smtp_delivery', 'database_integrity')),
  day_start INTEGER NOT NULL CHECK (day_start >= 0 AND day_start % 86400 = 0),
  observations INTEGER NOT NULL CHECK (observations >= 0),
  failures INTEGER NOT NULL CHECK (failures >= 0 AND failures <= observations),
  successes INTEGER NOT NULL CHECK (successes >= 0 AND failures + successes <= observations),
  metric_sum REAL,
  metric_min REAL,
  metric_max REAL,
  captured_at INTEGER NOT NULL CHECK (captured_at >= day_start),
  PRIMARY KEY (signal_key, day_start),
  CHECK ((signal_key = 'smtp_delivery' AND metric_sum IS NULL AND metric_min IS NULL AND metric_max IS NULL)
      OR (signal_key = 'database_integrity' AND metric_sum IS NOT NULL AND metric_min IS NOT NULL
        AND metric_max IS NOT NULL AND metric_min <= metric_max))
) STRICT;

CREATE INDEX owner_operational_learning_recent
  ON owner_operational_learning_day(signal_key, day_start DESC);

CREATE TABLE owner_operational_recommendation (
  signal_key TEXT NOT NULL CHECK (signal_key IN ('smtp_delivery', 'database_integrity')),
  recommendation_key TEXT NOT NULL CHECK (recommendation_key IN (
    'review_smtp_delivery', 'review_database_integrity', 'review_database_latency'
  )),
  window_start INTEGER NOT NULL CHECK (window_start >= 0 AND window_start % 86400 = 0),
  window_end INTEGER NOT NULL CHECK (window_end = window_start + 604800),
  issued_at INTEGER NOT NULL CHECK (issued_at >= window_end),
  evidence_count INTEGER NOT NULL CHECK (evidence_count > 0),
  PRIMARY KEY (signal_key, recommendation_key, window_start),
  CHECK ((signal_key = 'smtp_delivery' AND recommendation_key = 'review_smtp_delivery') OR
    (signal_key = 'database_integrity' AND recommendation_key IN ('review_database_integrity', 'review_database_latency')))
) STRICT;

CREATE TABLE owner_operational_learning_feedback (
  feedback_id TEXT PRIMARY KEY NOT NULL CHECK (length(feedback_id) = 36),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) = 36),
  administrator_id TEXT NOT NULL REFERENCES administrator_owner(administrator_id),
  signal_key TEXT NOT NULL CHECK (signal_key IN ('smtp_delivery', 'database_integrity')),
  recommendation_key TEXT NOT NULL CHECK (recommendation_key IN (
    'review_smtp_delivery', 'review_database_integrity', 'review_database_latency'
  )),
  window_start INTEGER NOT NULL CHECK (window_start >= 0 AND window_start % 86400 = 0),
  window_end INTEGER NOT NULL CHECK (window_end = window_start + 604800),
  outcome TEXT NOT NULL CHECK (outcome IN ('improved', 'no_change', 'regressed', 'not_applied')),
  occurred_at INTEGER NOT NULL CHECK (occurred_at >= window_end),
  CHECK ((signal_key = 'smtp_delivery' AND recommendation_key = 'review_smtp_delivery') OR
    (signal_key = 'database_integrity' AND recommendation_key IN ('review_database_integrity', 'review_database_latency'))),
  UNIQUE (administrator_id, signal_key, recommendation_key, window_start),
  FOREIGN KEY (signal_key, recommendation_key, window_start)
    REFERENCES owner_operational_recommendation(signal_key, recommendation_key, window_start)
) STRICT;

CREATE INDEX owner_operational_learning_feedback_recent
  ON owner_operational_learning_feedback(occurred_at DESC, recommendation_key);

CREATE TRIGGER owner_operational_learning_feedback_no_update
BEFORE UPDATE ON owner_operational_learning_feedback
BEGIN
  SELECT RAISE(ABORT, 'operational feedback is append-only');
END;
