const tiers = Object.freeze(["basic", "silver", "gold", "platinum", "vip_success_partner"]);

const targets = {
  consumer: [10000, 25000, 50000, 100000],
  retailer: [50000, 150000, 400000, 1000000],
  supplier: [50000, 150000, 400000, 1000000],
  sales_representative: [100000, 250000, 500000, 1000000],
  factory: [500000, 1000000, 2000000, 4000000],
  courier: [1500, 3000, 6000, 15000],
};

function ruleFor(role) {
  if (!Object.hasOwn(targets, role)) throw new TypeError("invalid membership role");
  const unit = role === "courier" ? "completed_deliveries" : "egp_minor";
  const multiplier = role === "courier" ? 1 : 100;
  return { unit, thresholds: [0, ...targets[role].map(target => target * multiplier)] };
}

export function membershipProgress(role, eligibleProgress) {
  const { unit, thresholds } = ruleFor(role);
  if (!Number.isSafeInteger(eligibleProgress) || eligibleProgress < 0) {
    throw new TypeError("invalid membership progress");
  }
  const level = thresholds.findLastIndex(target => eligibleProgress >= target);
  const next = thresholds[level + 1];
  return {
    tier: tiers[level],
    unit,
    eligibleProgress,
    completedTiers: tiers.slice(0, level),
    lockedTiers: tiers.slice(level + 2),
    next: next === undefined ? null : {
      tier: tiers[level + 1], target: next, remaining: next - eligibleProgress,
    },
  };
}

export async function readOwnMembershipProgress(db, actor) {
  const row = await db.prepare(`
    SELECT COALESCE(registered.role, CASE subscriber.role WHEN 'retailer' THEN 'merchant' ELSE subscriber.role END) AS registeredRole,
      subscriber.role AS databaseRole, subscriber.full_name AS name,
      identity.membership_number AS membershipNumber, identity.joined_at AS joinedAt,
      COALESCE(SUM(event.amount), 0) AS total
    FROM subscriber
    LEFT JOIN subscriber_registered_role AS registered ON registered.subscriber_id = subscriber.id
    JOIN subscriber_membership_identity AS identity ON identity.subscriber_id = subscriber.id
    LEFT JOIN subscriber_membership_progress_event AS event ON event.subscriber_id = subscriber.id
    WHERE subscriber.id = ?1 AND subscriber.state = 'active'
    GROUP BY subscriber.id
  `).bind(actor.subscriberId).first();
  if (!row) return null;
  const { registeredRole, name, membershipNumber, joinedAt, total } = row;
  const thresholdsRole = registeredRole === "merchant" ? "retailer" : registeredRole;
  return { role: registeredRole, name, membershipNumber, joinedAt, ...membershipProgress(thresholdsRole, total) };
}

// Keep this write path off public routes until eligibility and reversal rules are approved.
export async function recordControlledMembershipProgress(db, {
  enabled, subscriberId, role, sourceId, amount, now,
}) {
  if (enabled !== true) throw new Error("membership progression disabled");
  const { thresholds, unit } = ruleFor(role);
  if (typeof subscriberId !== "string" || !subscriberId || typeof sourceId !== "string" ||
      !/^[A-Za-z0-9_.:-]{1,128}$/.test(sourceId) || !Number.isSafeInteger(amount) ||
      amount <= 0 || (unit === "completed_deliveries" && amount !== 1) ||
      !Number.isSafeInteger(now) || now < 0) throw new TypeError("invalid membership source");

  const [entry, , progress] = await db.batch([
    db.prepare(`
      INSERT INTO subscriber_membership_progress_event(subscriber_id, source_id, amount, recorded_at)
      SELECT id, ?2, ?4, ?5 FROM subscriber WHERE id = ?1 AND role = ?3 AND state = 'active'
      ON CONFLICT(subscriber_id, source_id) DO NOTHING
      RETURNING subscriber_id
    `).bind(subscriberId, sourceId, role, amount, now),
    db.prepare(`
      WITH eligible AS (
        SELECT event.subscriber_id, SUM(event.amount) AS total
        FROM subscriber_membership_progress_event AS event
        JOIN subscriber ON subscriber.id = event.subscriber_id
        WHERE subscriber.id = ?1 AND subscriber.role = ?2 AND subscriber.state = 'active'
      ),
      boundaries(level, target) AS (VALUES (1, ?4), (2, ?5), (3, ?6), (4, ?7))
      INSERT INTO subscriber_membership_upgrade(subscriber_id, level, eligible_progress, upgraded_at)
      SELECT subscriber_id, level, total, ?3 FROM eligible JOIN boundaries ON total >= target
      WHERE subscriber_id IS NOT NULL
      ON CONFLICT(subscriber_id, level) DO NOTHING
    `).bind(subscriberId, role, now, ...thresholds.slice(1)),
    db.prepare(`
      SELECT COALESCE(SUM(event.amount), 0) AS total
      FROM subscriber
      LEFT JOIN subscriber_membership_progress_event AS event ON event.subscriber_id = subscriber.id
      WHERE subscriber.id = ?1 AND subscriber.role = ?2 AND subscriber.state = 'active'
      GROUP BY subscriber.id
    `).bind(subscriberId, role),
  ]);
  if (!progress.results.length) return null;
  return { counted: entry.results.length === 1, ...membershipProgress(role, progress.results[0].total) };
}
