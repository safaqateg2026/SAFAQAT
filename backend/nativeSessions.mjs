import { createSessionSecret, digestSessionToken } from "./sessions.mjs";

const persistentSeconds = 30 * 24 * 60 * 60;

export async function issueNativeSession(database, accountId, now) {
  if (typeof accountId !== "string" || !accountId || !Number.isSafeInteger(now) || now < 0) return null;
  const { token, tokenDigest } = await createSessionSecret();
  const expiresAt = now + persistentSeconds;
  const row = await database.prepare(`
    INSERT INTO subscriber_native_session(token_digest, account_id, issued_at, last_seen_at, expires_at)
    SELECT ?1, id, ?3, ?3, ?4 FROM subscriber_native_account
    WHERE id = ?2 AND account_state = 'active'
    RETURNING token_digest
  `).bind(tokenDigest, accountId, now, expiresAt).first();
  return row ? { token, expiresAt } : null;
}

export async function findNativeSession(database, token, now) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(now)) return null;
  return database.prepare(`
    SELECT account.id AS accountId, account.email, account.preferred_role AS preferredRole,
      account.subscriber_id AS subscriberId, account.account_state AS accountState,
      session.expires_at AS expiresAt,
      subscriber.state AS memberState,
      COALESCE(registered.role,
        CASE subscriber.role WHEN 'retailer' THEN 'merchant' ELSE subscriber.role END) AS memberRole
    FROM subscriber_native_session AS session
    JOIN subscriber_native_account AS account ON account.id = session.account_id
    LEFT JOIN subscriber ON subscriber.id = account.subscriber_id
    LEFT JOIN subscriber_registered_role AS registered ON registered.subscriber_id = subscriber.id
    WHERE session.token_digest = ?1 AND session.issued_at <= ?2 AND session.expires_at > ?2
      AND session.revoked_at IS NULL AND account.account_state = 'active'
  `).bind(await digestSessionToken(token), now).first();
}

export async function touchNativeSession(database, token, now) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(now)) return false;
  const result = await database.prepare(`
    UPDATE subscriber_native_session SET last_seen_at = ?2
    WHERE token_digest = ?1 AND last_seen_at <= ?2 AND expires_at > ?2 AND revoked_at IS NULL
      AND ?2 - last_seen_at >= 900
  `).bind(await digestSessionToken(token), now).run();
  return result.success;
}

export async function revokeNativeSession(database, token, now) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(now)) return false;
  const row = await database.prepare(`
    UPDATE subscriber_native_session SET revoked_at = ?2
    WHERE token_digest = ?1 AND issued_at <= ?2 AND revoked_at IS NULL
    RETURNING account_id
  `).bind(await digestSessionToken(token), now).first();
  return Boolean(row);
}

export { persistentSeconds as nativeSessionLifetimeSeconds };
