import assert from "node:assert/strict";
import test from "node:test";
import { analyzeOperationalHistory } from "../operationalLearning.mjs";

const now = 2082758400;
const day = Math.floor(now / 86400) * 86400;
const row = (signal_key, offset, values = {}) => ({ signal_key, day_start: day - offset * 86400,
  observations: 1, failures: 0, successes: 1, metric_sum: signal_key === "database_integrity" ? 10 : null, ...values });

test("recommends only repeated SMTP failures across multiple days", () => {
  const low = analyzeOperationalHistory({ rows: [row("smtp_delivery", 1, { failures: 2, successes: 0 })], feedbackRows: [], database: { status: "healthy", foreignKeyViolations: 0 }, now });
  assert.equal(low.recommendations.length, 0);
  const repeated = analyzeOperationalHistory({ rows: [
    row("smtp_delivery", 1, { failures: 2, successes: 0 }), row("smtp_delivery", 2, { failures: 1, successes: 0 }),
  ], feedbackRows: [], database: { status: "healthy", foreignKeyViolations: 0 }, now });
  assert.deepEqual(repeated.recommendations.map(item => item.recommendationKey), ["review_smtp_delivery"]);
});

test("compares database latency only with an adequate baseline and incorporates recorded outcomes", () => {
  const rows = [row("database_integrity", 8), row("database_integrity", 9), row("database_integrity", 10)];
  const insufficient = analyzeOperationalHistory({ rows: rows.slice(0, 2), feedbackRows: [], database: { status: "healthy", foreignKeyViolations: 0, queryLatencyMs: 40 }, now });
  assert.equal(insufficient.recommendations.length, 0);
  const enough = analyzeOperationalHistory({ rows, feedbackRows: [{ recommendation_key: "review_database_latency", total: 3, improved: 0, unchanged: 0, regressed: 3, notApplied: 0 }], database: { status: "healthy", foreignKeyViolations: 0, queryLatencyMs: 25 }, now });
  assert.equal(enough.recommendations[0].recommendationKey, "review_database_latency");
  assert.equal(enough.recommendations[0].learningState, "review_before_repeat");
  const learned = analyzeOperationalHistory({ rows, feedbackRows: [{ recommendation_key: "review_database_latency", total: 3, improved: 3, unchanged: 0, regressed: 0, notApplied: 0 }], database: { status: "healthy", foreignKeyViolations: 0, queryLatencyMs: 25 }, now });
  assert.equal(learned.recommendations[0].learningState, "learned");
  assert.equal(learned.recommendations[0].feedback.successRate, 80);
});
