const daySeconds = 86400;
const windowSeconds = 7 * daySeconds;
const memoryDays = 90;
const feedbackDays = 90;
const sampleThrottleSeconds = 900;

const validRecommendation = new Map([
  ["smtp_delivery", new Set(["review_smtp_delivery"])],
  ["database_integrity", new Set(["review_database_integrity", "review_database_latency"])],
]);

function safeCount(value) {
  return Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
}

function dailyTotals(rows, signalKey, start, end) {
  const selected = rows.filter(row => row.signal_key === signalKey && row.day_start >= start && row.day_start < end);
  const observations = selected.reduce((sum, row) => sum + safeCount(row.observations), 0);
  const failures = selected.reduce((sum, row) => sum + safeCount(row.failures), 0);
  const successes = selected.reduce((sum, row) => sum + safeCount(row.successes), 0);
  const failureDays = selected.reduce((sum, row) => sum + (safeCount(row.failures) > 0 ? 1 : 0), 0);
  const metricTotal = selected.reduce((sum, row) => sum + (Number.isFinite(Number(row.metric_sum)) ? Number(row.metric_sum) : 0), 0);
  return {
    observations, failures, successes, failureDays,
    failureRate: observations ? failures / observations : null,
    averageMetric: observations ? metricTotal / observations : null,
  };
}

function feedbackSummary(rows, recommendationKey) {
  const row = rows.find(item => item.recommendation_key === recommendationKey);
  const total = safeCount(row?.total);
  const improved = safeCount(row?.improved);
  const unchanged = safeCount(row?.unchanged);
  const regressed = safeCount(row?.regressed);
  const notApplied = safeCount(row?.notApplied);
  return {
    total, improved, unchanged, regressed, notApplied,
    successRate: total >= 3 ? Math.round(((improved + 1) / (total + 2)) * 100) : null,
    repeatWarning: total >= 3 && improved < regressed + unchanged,
  };
}

function buildRecommendation(signalKey, recommendationKey, windowStart, windowEnd, evidenceCount, feedback) {
  return {
    reference: `${signalKey}:${recommendationKey}:${windowStart}`,
    signalKey, recommendationKey, windowStart, windowEnd,
    evidenceCount, feedback,
    learningState: feedback.total < 3 ? "insufficient_feedback" : feedback.repeatWarning ? "review_before_repeat" : "learned",
  };
}

export function analyzeOperationalHistory({ rows, feedbackRows, database, now }) {
  const dayStart = Math.floor(now / daySeconds) * daySeconds;
  const windowEnd = dayStart;
  const windowStart = windowEnd - windowSeconds;
  const baselineStart = windowStart - windowSeconds;
  const recentSmtp = dailyTotals(rows, "smtp_delivery", windowStart, windowEnd);
  const baselineSmtp = dailyTotals(rows, "smtp_delivery", baselineStart, windowStart);
  const recentDatabase = dailyTotals(rows, "database_integrity", windowStart, windowEnd);
  const baselineDatabase = dailyTotals(rows, "database_integrity", baselineStart, windowStart);
  const databaseStatus = database?.status === "healthy" || database?.status === "degraded" ? database.status : "unavailable";
  const foreignKeyViolations = Number.isSafeInteger(database?.foreignKeyViolations) && database.foreignKeyViolations >= 0
    ? database.foreignKeyViolations : null;
  const queryLatencyMs = Number.isFinite(database?.queryLatencyMs) && database.queryLatencyMs >= 0
    ? database.queryLatencyMs : null;
  const recommendations = [];

  if (recentSmtp.failures >= 3 && recentSmtp.failureDays >= 2) {
    recommendations.push(buildRecommendation("smtp_delivery", "review_smtp_delivery", windowStart, windowEnd,
      recentSmtp.failures, feedbackSummary(feedbackRows, "review_smtp_delivery")));
  }
  if (databaseStatus === "degraded" || (foreignKeyViolations !== null && foreignKeyViolations > 0)) {
    recommendations.push(buildRecommendation("database_integrity", "review_database_integrity", windowStart, windowEnd,
      Math.max(1, foreignKeyViolations ?? 0), feedbackSummary(feedbackRows, "review_database_integrity")));
  } else if (queryLatencyMs !== null && baselineDatabase.observations >= 3 && baselineDatabase.averageMetric > 0 &&
      queryLatencyMs >= baselineDatabase.averageMetric * 2) {
    recommendations.push(buildRecommendation("database_integrity", "review_database_latency", windowStart, windowEnd,
      baselineDatabase.observations, feedbackSummary(feedbackRows, "review_database_latency")));
  }

  return {
    observedAt: now,
    source: "owner operational aggregates and verified database health checks",
    window: { start: windowStart, end: windowEnd, seconds: windowSeconds },
    smtpDelivery: {
      ...recentSmtp,
      baselineObservations: baselineSmtp.observations,
      baselineFailures: baselineSmtp.failures,
      baselineFailureRate: baselineSmtp.observations >= 3 ? baselineSmtp.failureRate : null,
      rateChangePercentagePoints: recentSmtp.observations >= 3 && baselineSmtp.observations >= 3
        ? Math.round(((recentSmtp.failureRate - baselineSmtp.failureRate) * 100) * 10) / 10 : null,
    },
    database: {
      status: databaseStatus,
      foreignKeyViolations,
      queryLatencyMs,
      source: "authenticated D1 health query",
      baselineObservations: baselineDatabase.observations,
      baselineAverageLatencyMs: baselineDatabase.observations >= 3 && baselineDatabase.averageMetric !== null
        ? Math.round(baselineDatabase.averageMetric * 10) / 10 : null,
    },
    recommendations,
    recommendationState: recommendations.length ? "actionable_pattern" :
      (recentSmtp.observations + baselineSmtp.observations + recentDatabase.observations + baselineDatabase.observations >= 3
        ? "no_recurring_pattern" : "insufficient_history"),
  };
}

export async function readOperationalLearning(database, { now, liveDatabase }) {
  if (!Number.isSafeInteger(now) || now < 0) throw new TypeError("invalid learning clock");
  const dayStart = Math.floor(now / daySeconds) * daySeconds;
  const memoryCutoff = dayStart - memoryDays * daySeconds;
  const currentWindowStart = dayStart - windowSeconds;
  const baselineWindowStart = currentWindowStart - windowSeconds;
  const smtpSince = dayStart - memoryDays * daySeconds;

  await database.prepare(`INSERT INTO owner_operational_learning_day
      (signal_key, day_start, observations, failures, successes, metric_sum, metric_min, metric_max, captured_at)
    SELECT 'smtp_delivery', CAST(strftime('%s', date(requested_at, 'unixepoch')) AS INTEGER), COUNT(*),
      SUM(CASE WHEN outcome = 'failed' THEN 1 ELSE 0 END),
      SUM(CASE WHEN outcome = 'smtp_accepted' THEN 1 ELSE 0 END), NULL, NULL, NULL, ?2
    FROM administrator_owner_bootstrap_delivery_attempt
    WHERE requested_at >= ?1 AND requested_at < ?2 AND outcome IN ('failed', 'smtp_accepted')
    GROUP BY date(requested_at, 'unixepoch')
    ON CONFLICT(signal_key, day_start) DO UPDATE SET observations = excluded.observations,
      failures = excluded.failures, successes = excluded.successes, captured_at = excluded.captured_at`)
    .bind(smtpSince, now).run();

  const hasLatency = Number.isFinite(liveDatabase?.queryLatencyMs) && liveDatabase.queryLatencyMs >= 0;
  if (hasLatency) {
    const failed = liveDatabase.status === "healthy" ? 0 : 1;
    await database.prepare(`INSERT INTO owner_operational_learning_day
        (signal_key, day_start, observations, failures, successes, metric_sum, metric_min, metric_max, captured_at)
      VALUES ('database_integrity', ?1, 1, ?2, ?3, ?4, ?4, ?4, ?5)
      ON CONFLICT(signal_key, day_start) DO UPDATE SET
        observations = observations + 1, failures = failures + excluded.failures,
        successes = successes + excluded.successes, metric_sum = metric_sum + excluded.metric_sum,
        metric_min = MIN(metric_min, excluded.metric_min), metric_max = MAX(metric_max, excluded.metric_max),
        captured_at = excluded.captured_at
      WHERE captured_at <= ?5 - ?6`)
      .bind(dayStart, failed, 1 - failed, liveDatabase.queryLatencyMs, now, sampleThrottleSeconds).run();
  }
  await database.prepare("DELETE FROM owner_operational_learning_day WHERE day_start < ?1").bind(memoryCutoff).run();
  await database.prepare("DELETE FROM owner_operational_learning_feedback WHERE occurred_at < ?1")
    .bind(now - feedbackDays * daySeconds).run();

  const [memory, outcomes] = await Promise.all([
    database.prepare(`SELECT signal_key, day_start, observations, failures, successes, metric_sum
      FROM owner_operational_learning_day WHERE day_start >= ?1 AND day_start < ?2
      ORDER BY day_start DESC, signal_key LIMIT 28`).bind(baselineWindowStart, dayStart).all(),
    database.prepare(`SELECT recommendation_key, COUNT(*) AS total,
        SUM(CASE WHEN outcome = 'improved' THEN 1 ELSE 0 END) AS improved,
        SUM(CASE WHEN outcome = 'no_change' THEN 1 ELSE 0 END) AS unchanged,
        SUM(CASE WHEN outcome = 'regressed' THEN 1 ELSE 0 END) AS regressed,
        SUM(CASE WHEN outcome = 'not_applied' THEN 1 ELSE 0 END) AS notApplied
      FROM owner_operational_learning_feedback WHERE occurred_at >= ?1
      GROUP BY recommendation_key LIMIT 3`).bind(now - feedbackDays * daySeconds).all(),
  ]);
  const result = analyzeOperationalHistory({ rows: memory.results ?? [], feedbackRows: outcomes.results ?? [], database: liveDatabase, now });

  for (const item of result.recommendations) {
    await database.prepare(`INSERT INTO owner_operational_recommendation
        (signal_key, recommendation_key, window_start, window_end, issued_at, evidence_count)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT(signal_key, recommendation_key, window_start) DO UPDATE SET
        issued_at = excluded.issued_at, evidence_count = excluded.evidence_count`)
      .bind(item.signalKey, item.recommendationKey, item.windowStart, item.windowEnd, now, item.evidenceCount).run();
  }
  await database.prepare("DELETE FROM owner_operational_recommendation WHERE window_end < ?1")
    .bind(dayStart - memoryDays * daySeconds).run();
  return result;
}

export async function recordOperationalLearningFeedback(database, { actorId, body, now }) {
  const validUuid = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
  const keys = ["feedbackId", "idempotencyKey", "signalKey", "recommendationKey", "windowStart", "windowEnd", "outcome"];
  if (!body || Object.keys(body).length !== keys.length || keys.some(key => !(key in body)) ||
      !validUuid(body.feedbackId) || !validUuid(body.idempotencyKey) ||
      !validRecommendation.get(body.signalKey)?.has(body.recommendationKey) ||
      !Number.isSafeInteger(body.windowStart) || !Number.isSafeInteger(body.windowEnd) ||
      !["improved", "no_change", "regressed", "not_applied"].includes(body.outcome)) {
    return { status: 400, body: { error: "invalid_feedback" } };
  }
  const dayStart = Math.floor(now / daySeconds) * daySeconds;
  if (body.windowStart !== dayStart - windowSeconds || body.windowEnd !== dayStart) {
    return { status: 400, body: { error: "feedback_window_invalid" } };
  }
  const recommendation = await database.prepare(`SELECT evidence_count FROM owner_operational_recommendation
    WHERE signal_key = ?1 AND recommendation_key = ?2 AND window_start = ?3 AND window_end = ?4`)
    .bind(body.signalKey, body.recommendationKey, body.windowStart, body.windowEnd).first();
  if (!recommendation) return { status: 404, body: { error: "recommendation_not_found" } };
  const existing = await database.prepare(`SELECT outcome, idempotency_key, signal_key, recommendation_key, window_start, window_end, administrator_id
    FROM owner_operational_learning_feedback
    WHERE idempotency_key = ?1 OR feedback_id = ?6 OR (administrator_id = ?2 AND signal_key = ?3
      AND recommendation_key = ?4 AND window_start = ?5)`)
    .bind(body.idempotencyKey, actorId, body.signalKey, body.recommendationKey, body.windowStart, body.feedbackId).first();
  if (existing) {
    const sameSubmission = existing.administrator_id === actorId && existing.idempotency_key === body.idempotencyKey &&
      existing.signal_key === body.signalKey && existing.recommendation_key === body.recommendationKey &&
      existing.window_start === body.windowStart && existing.window_end === body.windowEnd && existing.outcome === body.outcome;
    return sameSubmission
      ? { status: 200, body: { recorded: true, alreadyRecorded: true } }
      : { status: 409, body: { error: "feedback_already_recorded" } };
  }
  const inserted = await database.prepare(`INSERT OR IGNORE INTO owner_operational_learning_feedback
      (feedback_id, idempotency_key, administrator_id, signal_key, recommendation_key,
       window_start, window_end, outcome, occurred_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) RETURNING feedback_id`)
    .bind(body.feedbackId, body.idempotencyKey, actorId, body.signalKey, body.recommendationKey,
      body.windowStart, body.windowEnd, body.outcome, now).first();
  return inserted ? { status: 201, body: { recorded: true, feedbackId: inserted.feedback_id } }
    : { status: 409, body: { error: "feedback_not_recorded" } };
}
