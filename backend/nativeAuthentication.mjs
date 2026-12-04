import { scrypt as nodeScrypt } from "node:crypto";
import { findActiveOwnerSession, OWNER_EMAIL, readOwnerSessionCookie } from "./ownerAuthentication.mjs";
import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { nativeAuthEmailConfigured, sendNativeAuthEmail } from "./providers/nativeAuthEmail.mjs";
import { clearNativeSessionCookie, readNativeSessionCookie, writeNativeSessionCookie } from "./nativeSessionCookie.mjs";
import { findNativeSession, issueNativeSession, revokeNativeSession } from "./nativeSessions.mjs";

const roles = new Set(["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"]);
const challengeSeconds = 30 * 60;
const encoder = new TextEncoder();
const genericRecovery = { state: "instructions_if_account_exists" };
const demoOrigin = "https://safaqat-testing.pages.dev";
let dummyHashPromise;

function policyVersions(env) {
  try {
    const value = JSON.parse(env.NATIVE_AUTH_POLICY_VERSIONS ?? "");
    if (!value || typeof value !== "object" || Array.isArray(value) ||
      !["terms", "privacy"].every(key => typeof value[key] === "string" && /^[A-Za-z0-9._-]{1,100}$/.test(value[key]))) return null;
    return { terms: value.terms, privacy: value.privacy };
  } catch { return null; }
}

function canonicalOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value && !url.username && !url.password;
  } catch { return false; }
}

export function nativeAuthConfigured(env) {
  return env.NATIVE_AUTH_ENABLED === "true" && canonicalOrigin(env.APP_ORIGIN) && Boolean(env.DB) &&
    typeof env.AUTH_HMAC_SECRET === "string" && env.AUTH_HMAC_SECRET.length >= 32 &&
    nativeAuthEmailConfigured(env);
}

export function nativeRegistrationEnabled(env) {
  return nativeAuthConfigured(env) && env.NATIVE_AUTH_REGISTRATION_ENABLED === "true" && Boolean(policyVersions(env));
}

async function ownerTestRegistrationEnabled(request, env, now) {
  if (env.APP_ORIGIN !== demoOrigin || env.NATIVE_AUTH_OWNER_TEST_ENABLED !== "true" ||
      !nativeAuthConfigured(env) || !policyVersions(env)) return false;
  const token = readOwnerSessionCookie(request.headers.get("Cookie"));
  if (!token) return false;
  try {
    const owner = await findActiveOwnerSession(env.DB, token, now);
    return owner?.email?.toLowerCase() === OWNER_EMAIL;
  } catch {
    return false;
  }
}

async function registrationEnabledForRequest(request, env, now) {
  return nativeRegistrationEnabled(env) || await ownerTestRegistrationEnabled(request, env, now);
}

function response(status, body, cookie) {
  const headers = new Headers({
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(body, { status, headers });
}

function safeOrigin(request, env) {
  return request.headers.get("Origin") === env.APP_ORIGIN;
}

async function readBody(request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return null;
  try {
    const bytes = await readBoundedBody(request, 4096);
    return bytes ? JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) : null;
  } catch { return null; }
}

function randomHex(length = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function importHmac(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

async function sign(key, values) {
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(values))));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeEmail(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value.trim())
    ? value.trim().toLowerCase() : null;
}

function validName(value) {
  return typeof value === "string" && [...value.trim()].length >= 2 && [...value.trim()].length <= 120 &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function validPassword(value) {
  return typeof value === "string" && [...value].length >= 8 && [...value].length <= 128 && !/[\u0000\u007f]/.test(value);
}

function scryptKey(password, salt) {
  return new Promise((resolve, reject) => {
    nodeScrypt(password, salt, 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(new Uint8Array(key));
    });
  });
}

async function passwordHash(password) {
  if (!validPassword(password)) throw new TypeError("invalid password");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `scrypt$32768$8$1$${hex(salt)}$${hex(await scryptKey(password, salt))}`;
}

async function verifyPassword(password, storedHash) {
  if (!validPassword(password) || typeof storedHash !== "string") return false;
  const match = /^scrypt\$32768\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(storedHash);
  if (!match) return false;
  const salt = Uint8Array.from(match[1].match(/../g), byte => Number.parseInt(byte, 16));
  const expected = Uint8Array.from(match[2].match(/../g), byte => Number.parseInt(byte, 16));
  const actual = await scryptKey(password, salt);
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ actual[index];
  return difference === 0;
}

async function dummyVerify(password) {
  dummyHashPromise ??= passwordHash("SAFAQAT-invalid-login-dummy-value");
  return verifyPassword(password, await dummyHashPromise);
}

function trustedIp(request) {
  const value = request.headers.get("CF-Connecting-IP") ?? "unavailable";
  return value.length <= 64 && /^[0-9a-fA-F:.]+$/.test(value) ? value : "unavailable";
}

async function reserve(env, action, subject, now, windowSeconds, limit) {
  const key = await importHmac(env.AUTH_HMAC_SECRET);
  const subjectDigest = await sign(key, ["native-auth-rate", action, subject]);
  return reserveAuthAttempt(env.DB, { action, subjectDigest, now, windowSeconds, limit });
}

async function issueChallenge(database, accountId, purpose, now) {
  const id = crypto.randomUUID();
  const token = randomHex();
  const tokenDigest = await hashToken(token);
  const nonce = crypto.randomUUID();
  await database.batch([
    database.prepare(`UPDATE subscriber_native_challenge SET consumed_at = ?3, consumed_nonce = ?4
      WHERE account_id = ?1 AND purpose = ?2 AND consumed_at IS NULL`).bind(accountId, purpose, now, nonce),
    database.prepare(`INSERT INTO subscriber_native_challenge(id, account_id, purpose, token_digest, created_at, expires_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)`).bind(id, accountId, purpose, tokenDigest, now, now + challengeSeconds),
  ]);
  return token;
}

async function sendLink(env, email, purpose, token, delivery) {
  try {
    const sent = await delivery(env, { email, purpose, token });
    if (sent) return true;
  } catch { /* Do not emit addresses or SMTP responses. */ }
  console.error("safaqat_native_auth_email_failed", { purpose });
  return false;
}

async function existingMemberForEmail(database, email) {
  return database.prepare(`
    SELECT id, role, state, full_name FROM (
      SELECT s.id, COALESCE(r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END) AS role,
        s.state, s.full_name
      FROM subscriber AS s
      LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
      WHERE lower(s.email) = ?1 AND s.email_verified_at IS NOT NULL
      UNION
      SELECT s.id, COALESCE(r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END), s.state, s.full_name
      FROM subscriber_email_identity AS i JOIN subscriber AS s ON s.id = i.subscriber_id
      LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
      WHERE lower(i.email) = ?1
      UNION
      SELECT s.id, COALESCE(g.account_role, r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END), s.state, s.full_name
      FROM subscriber_google_registration_submission AS g
      JOIN subscriber_google_identity AS i ON i.subject = g.subject
      JOIN subscriber AS s ON s.id = i.subscriber_id
      LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
      WHERE lower(g.email) = ?1
    ) AS candidates
    GROUP BY id, role, state, full_name
    LIMIT 2
  `).bind(email).all();
}

function exactFields(input, fields) {
  return input && typeof input === "object" && !Array.isArray(input) &&
    Object.keys(input).length === fields.length && fields.every(field => Object.hasOwn(input, field));
}

function invalidCredentials() {
  return response(401, { error: "invalid_credentials" });
}

export async function handleNativeAuthentication(request, env, {
  clock = () => Math.floor(Date.now() / 1000), delivery = sendNativeAuthEmail,
} = {}) {
  const url = new URL(request.url);
  if (!canonicalOrigin(env.APP_ORIGIN) || url.protocol !== "https:" || url.origin !== env.APP_ORIGIN) {
    return response(403, { error: "origin_denied" });
  }
  const path = url.pathname;
  if (url.search) return response(404, { error: "not_found" });
  if (path !== "/api/auth/native/config" && !nativeAuthConfigured(env)) return response(503, { error: "native_auth_unavailable" });
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) return response(503, { error: "native_auth_unavailable" });

  if (path === "/api/auth/native/config") {
    if (request.method !== "GET" || url.search) return response(405, { error: "method_not_allowed" });
    const versions = policyVersions(env);
    return response(200, { enabled: nativeAuthConfigured(env), registrationEnabled: await registrationEnabledForRequest(request, env, now),
      ...(versions && { policyVersions: versions }) });
  }

  if (path === "/api/auth/native/register") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    if (!await registrationEnabledForRequest(request, env, now)) return response(503, { error: "registration_unavailable" });
    let stage = "parse_request";
    try {
    const input = await readBody(request);
    if (!exactFields(input, ["fullName", "email", "password", "confirmPassword", "role", "termsAccepted", "privacyAcknowledged", "ageEligible", "termsVersion", "privacyVersion"])) {
      return response(400, { error: "invalid_registration" });
    }
    const email = normalizeEmail(input.email);
    const versions = policyVersions(env);
    if (!validName(input.fullName) || !email || !validPassword(input.password) || input.password !== input.confirmPassword ||
      !roles.has(input.role) || input.termsAccepted !== true || input.privacyAcknowledged !== true || input.ageEligible !== true ||
      input.termsVersion !== versions.terms || input.privacyVersion !== versions.privacy) {
      return response(400, { error: "invalid_registration" });
    }
    stage = "rate_limit";
    const permitted = await reserve(env, "challenge_issue", ["ip", trustedIp(request)], now, 3600, 20) &&
      await reserve(env, "challenge_issue", ["email", email], now, 3600, 3);
    if (!permitted) return response(429, { error: "try_later" });

    stage = "password_hash";
    const digest = await passwordHash(input.password);
    const accountId = crypto.randomUUID();
    stage = "account_insert";
    const account = await env.DB.prepare(`INSERT INTO subscriber_native_account
      (id, email, full_name, password_hash, account_state, preferred_role, terms_version, privacy_version, age_eligible, accepted_at, created_at, password_changed_at)
      VALUES (?1, ?2, ?3, ?4, 'pending_email', ?5, ?6, ?7, 1, ?8, ?8, ?8)
      ON CONFLICT(email) DO NOTHING RETURNING id`)
      .bind(accountId, email, input.fullName.trim(), digest, input.role, versions.terms, versions.privacy, now).first();
    if (account) {
      stage = "confirmation_challenge";
      const token = await issueChallenge(env.DB, accountId, "confirm_email", now);
      stage = "confirmation_delivery";
      await sendLink(env, email, "confirm_email", token, delivery);
    } else {
      stage = "pending_account_lookup";
      const pending = await env.DB.prepare(`SELECT id, account_state FROM subscriber_native_account
        WHERE lower(email) = ?1 AND account_state IN ('pending_email', 'migration_pending')`).bind(email).first();
      if (pending) {
        const purpose = pending.account_state === "migration_pending" ? "migration" : "confirm_email";
        stage = "confirmation_challenge";
        const token = await issueChallenge(env.DB, pending.id, purpose, now);
        stage = "confirmation_delivery";
        await sendLink(env, email, purpose, token, delivery);
      }
    }
    return response(202, { state: "instructions_if_eligible" });
    } catch (error) {
      console.error("safaqat_native_registration_failure", {
        stage, kind: error instanceof Error ? error.name : "unknown",
      });
      throw error;
    }
  }

  if (path === "/api/auth/native/login") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const input = await readBody(request);
    if (!exactFields(input, ["email", "password"])) return invalidCredentials();
    const ipPermitted = await reserve(env, "challenge_verify", ["ip", trustedIp(request)], now, 900, 30);
    if (!ipPermitted) return response(429, { error: "try_later" });
    const email = normalizeEmail(input.email);
    if (!email || !validPassword(input.password)) {
      await dummyVerify(typeof input.password === "string" ? input.password.slice(0, 256) : "invalid");
      return invalidCredentials();
    }
    const permitted = await reserve(env, "challenge_verify", ["email", email], now, 900, 8);
    if (!permitted) return response(429, { error: "try_later" });
    const account = await env.DB.prepare(`SELECT id, password_hash FROM subscriber_native_account
      WHERE lower(email) = ?1 AND account_state = 'active'`).bind(email).first();
    const valid = account ? await verifyPassword(input.password, account.password_hash) : await dummyVerify(input.password);
    if (!account || !valid) return invalidCredentials();
    const session = await issueNativeSession(env.DB, account.id, now);
    if (!session) return invalidCredentials();
    return response(200, { state: "authenticated", expiresAt: session.expiresAt }, writeNativeSessionCookie(session.token));
  }

  if (path === "/api/auth/native/status") {
    if (request.method !== "GET" || url.search) return response(405, { error: "method_not_allowed" });
    const token = readNativeSessionCookie(request.headers.get("Cookie"));
    const actor = await findNativeSession(env.DB, token, now);
    if (!actor) return response(200, { state: "signed_out" });
    await env.DB.prepare(`UPDATE subscriber_native_session SET last_seen_at = ?2
      WHERE token_digest = ?1 AND ?2 - last_seen_at >= 900 AND expires_at > ?2 AND revoked_at IS NULL`)
      .bind(await hashToken(token), now).run();
    const member = actor.subscriberId && actor.memberState === "active" && actor.memberRole;
    return response(200, member
      ? { state: "member", role: actor.memberRole, expiresAt: actor.expiresAt }
      : { state: "account_only", email: actor.email, preferredRole: actor.preferredRole, expiresAt: actor.expiresAt });
  }

  if (path === "/api/auth/native/logout") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const token = readNativeSessionCookie(request.headers.get("Cookie"));
    if (token) await revokeNativeSession(env.DB, token, now);
    return response(200, { state: "signed_out" }, clearNativeSessionCookie());
  }

  if (path === "/api/auth/native/recovery") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const input = await readBody(request);
    const email = exactFields(input, ["email"]) ? normalizeEmail(input.email) : null;
    if (!email) return response(400, { error: "invalid_request" });
    const permitted = await reserve(env, "account_recovery", ["ip", trustedIp(request)], now, 3600, 10) &&
      await reserve(env, "account_recovery", ["email", email], now, 3600, 3);
    if (!permitted) return response(429, { error: "try_later" });
    let account = await env.DB.prepare(`SELECT id, account_state FROM subscriber_native_account WHERE lower(email) = ?1`)
      .bind(email).first();
    if (!account) {
      const candidates = await existingMemberForEmail(env.DB, email);
      const member = candidates.results.length === 1 ? candidates.results[0] : null;
      if (member && member.state === "active") {
        const accountId = crypto.randomUUID();
        account = await env.DB.prepare(`INSERT INTO subscriber_native_account
          (id, email, full_name, password_hash, account_state, preferred_role, subscriber_id, created_at)
          VALUES (?1, ?2, ?3, NULL, 'migration_pending', ?4, ?5, ?6)
          ON CONFLICT(email) DO NOTHING RETURNING id, account_state`)
          .bind(accountId, email, member.full_name, member.role, member.id, now).first();
      }
    }
    if (account && ["active", "migration_pending"].includes(account.account_state)) {
      const purpose = account.account_state === "migration_pending" ? "migration" : "password_reset";
      const token = await issueChallenge(env.DB, account.id, purpose, now);
      await sendLink(env, email, purpose, token, delivery);
    }
    return response(202, genericRecovery);
  }

  if (path === "/api/auth/native/challenge") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const input = await readBody(request);
    if (!exactFields(input, ["token"]) || typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token)) {
      return response(400, { error: "invalid_link" });
    }
    const challenge = await env.DB.prepare(`SELECT purpose FROM subscriber_native_challenge
      WHERE token_digest = ?1 AND expires_at > ?2 AND consumed_at IS NULL`)
      .bind(await hashToken(input.token), now).first();
    return challenge ? response(200, { purpose: challenge.purpose }) : response(410, { error: "link_expired" });
  }

  if (path === "/api/auth/native/confirm") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const input = await readBody(request);
    if (!exactFields(input, ["token"]) || typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token)) return response(400, { error: "invalid_link" });
    const tokenDigest = await hashToken(input.token);
    const challenge = await env.DB.prepare(`SELECT challenge.id, challenge.account_id, account.email
      FROM subscriber_native_challenge AS challenge JOIN subscriber_native_account AS account ON account.id = challenge.account_id
      WHERE challenge.token_digest = ?1 AND challenge.purpose = 'confirm_email' AND challenge.expires_at > ?2
        AND challenge.consumed_at IS NULL AND account.account_state = 'pending_email'`)
      .bind(tokenDigest, now).first();
    if (!challenge) return response(410, { error: "link_expired" });
    const members = await existingMemberForEmail(env.DB, challenge.email);
    const member = members.results.length === 1 ? members.results[0] : null;
    const nonce = crypto.randomUUID();
    const result = await env.DB.batch([
      env.DB.prepare(`UPDATE subscriber_native_challenge SET consumed_at = ?2, consumed_nonce = ?3
        WHERE id = ?1 AND purpose = 'confirm_email' AND expires_at > ?2 AND consumed_at IS NULL RETURNING id`)
        .bind(challenge.id, now, nonce),
      env.DB.prepare(`UPDATE subscriber_native_account SET account_state = 'active', email_verified_at = ?2,
        subscriber_id = COALESCE(subscriber_id, ?3)
        WHERE id = ?1 AND account_state = 'pending_email'
          AND EXISTS (SELECT 1 FROM subscriber_native_challenge WHERE id = ?4 AND consumed_nonce = ?5)
        RETURNING id`)
        .bind(challenge.account_id, now, member?.id ?? null, challenge.id, nonce),
    ]);
    if (!result[1]?.results?.length) return response(410, { error: "link_expired" });
    return response(200, { state: "email_confirmed" });
  }

  if (path === "/api/auth/native/reset") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const input = await readBody(request);
    if (!exactFields(input, ["token", "password", "confirmPassword", "termsAccepted", "privacyAcknowledged", "ageEligible"]) ||
      typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token) || !validPassword(input.password) ||
      input.password !== input.confirmPassword) return response(400, { error: "invalid_reset" });
    const tokenDigest = await hashToken(input.token);
    const challenge = await env.DB.prepare(`SELECT id, account_id, purpose FROM subscriber_native_challenge
      WHERE token_digest = ?1 AND purpose IN ('password_reset', 'migration') AND expires_at > ?2 AND consumed_at IS NULL`)
      .bind(tokenDigest, now).first();
    if (!challenge) return response(410, { error: "link_expired" });
    const versions = policyVersions(env);
    if (challenge.purpose === "migration" && (!versions || input.termsAccepted !== true || input.privacyAcknowledged !== true || input.ageEligible !== true)) {
      return response(400, { error: "policy_acceptance_required" });
    }
    const encoded = await passwordHash(input.password);
    const nonce = crypto.randomUUID();
    const policySql = challenge.purpose === "migration"
      ? `, terms_version = ?4, privacy_version = ?5, age_eligible = 1, accepted_at = ?6`
      : "";
    const bindValues = challenge.purpose === "migration"
      ? [challenge.account_id, encoded, now, versions.terms, versions.privacy, now, challenge.id, nonce]
      : [challenge.account_id, encoded, now, challenge.id, nonce];
    const policyMark = challenge.purpose === "migration" ? "?7" : "?4";
    const nonceMark = challenge.purpose === "migration" ? "?8" : "?5";
    const result = await env.DB.batch([
      env.DB.prepare(`UPDATE subscriber_native_challenge SET consumed_at = ?2, consumed_nonce = ?3
        WHERE id = ?1 AND expires_at > ?2 AND consumed_at IS NULL RETURNING id`).bind(challenge.id, now, nonce),
      env.DB.prepare(`UPDATE subscriber_native_account SET account_state = 'active', password_hash = ?2,
        password_changed_at = ?3, email_verified_at = COALESCE(email_verified_at, ?3)${policySql}
        WHERE id = ?1 AND account_state IN ('active', 'migration_pending')
          AND EXISTS (SELECT 1 FROM subscriber_native_challenge WHERE id = ${policyMark} AND consumed_nonce = ${nonceMark})
        RETURNING id`).bind(...bindValues),
      env.DB.prepare(`UPDATE subscriber_native_session SET revoked_at = ?2 WHERE account_id = ?1 AND revoked_at IS NULL`)
        .bind(challenge.account_id, now),
    ]);
    if (!result[1]?.results?.length) return response(410, { error: "link_expired" });
    return response(200, { state: "password_updated" }, clearNativeSessionCookie());
  }

  if (path === "/api/auth/native/delete/request") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const token = readNativeSessionCookie(request.headers.get("Cookie"));
    const actor = await findNativeSession(env.DB, token, now);
    if (!actor) return response(401, { error: "authentication_required" });
    const permitted = await reserve(env, "account_recovery", ["account", actor.accountId], now, 3600, 3);
    if (!permitted) return response(429, { error: "try_later" });
    const challengeToken = await issueChallenge(env.DB, actor.accountId, "delete_account", now);
    await sendLink(env, actor.email, "delete_account", challengeToken, delivery);
    return response(202, { state: "deletion_confirmation_sent_if_delivery_succeeds" });
  }

  if (path === "/api/auth/native/delete/confirm") {
    if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
    if (!safeOrigin(request, env)) return response(403, { error: "origin_required" });
    const input = await readBody(request);
    if (!exactFields(input, ["token"]) || typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token)) return response(400, { error: "invalid_link" });
    const tokenDigest = await hashToken(input.token);
    const challenge = await env.DB.prepare(`SELECT challenge.id, challenge.account_id, account.subscriber_id
      FROM subscriber_native_challenge AS challenge JOIN subscriber_native_account AS account ON account.id = challenge.account_id
      WHERE challenge.token_digest = ?1 AND challenge.purpose = 'delete_account' AND challenge.expires_at > ?2
        AND challenge.consumed_at IS NULL AND account.account_state = 'active'`)
      .bind(tokenDigest, now).first();
    if (!challenge) return response(410, { error: "link_expired" });
    const nonce = crypto.randomUUID();
    const result = await env.DB.batch([
      env.DB.prepare(`UPDATE subscriber_native_challenge SET consumed_at = ?2, consumed_nonce = ?3
        WHERE id = ?1 AND expires_at > ?2 AND consumed_at IS NULL RETURNING id`).bind(challenge.id, now, nonce),
      env.DB.prepare(`UPDATE subscriber_native_account SET account_state = 'deletion_requested', password_hash = NULL
        WHERE id = ?1 AND subscriber_id IS NOT NULL AND account_state = 'active'
          AND EXISTS (SELECT 1 FROM subscriber_native_challenge WHERE id = ?2 AND consumed_nonce = ?3)
        RETURNING id`).bind(challenge.account_id, challenge.id, nonce),
      env.DB.prepare(`DELETE FROM subscriber_native_session WHERE account_id = ?1 AND EXISTS
        (SELECT 1 FROM subscriber_native_challenge WHERE id = ?2 AND consumed_nonce = ?3)`)
        .bind(challenge.account_id, challenge.id, nonce),
      env.DB.prepare(`DELETE FROM subscriber_native_account WHERE id = ?1 AND subscriber_id IS NULL
        AND EXISTS (SELECT 1 FROM subscriber_native_challenge WHERE id = ?2 AND consumed_nonce = ?3)`)
        .bind(challenge.account_id, challenge.id, nonce),
    ]);
    if (!result[0]?.results?.length) return response(410, { error: "link_expired" });
    return response(200, { state: challenge.subscriber_id ? "membership_retained_for_review" : "account_deleted" }, clearNativeSessionCookie());
  }

  return response(404, { error: "not_found" });
}
