import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { sendGmailSmtpMessage } from "./providers/gmailSmtp.mjs";
import { sendRegistrationEmailVerification } from "./providers/phoneAuthorizationEmail.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { ownerTestFixturesEnabled } from "./ownerAdminEnvironment.mjs";

export const OWNER_EMAIL = "safaqat.eg2026@gmail.com";
export const OWNER_MEMBERSHIP_NUMBER = "000000";
const bootstrapLifetime = 600;
const otpLifetime = 120;
const sessionLifetime = 28800;
const encoder = new TextEncoder();

function json(status, body, cookies = []) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function bytesToHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value) {
  return Uint8Array.from(value.match(/.{2}/g) ?? [], pair => Number.parseInt(pair, 16));
}

function randomHex(size = 32) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function randomCode() {
  const bytes = new Uint32Array(1);
  do crypto.getRandomValues(bytes); while (bytes[0] >= 4294000000);
  return String(bytes[0] % 1000000).padStart(6, "0");
}

async function digest(value) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

async function hmac(secret, fields) {
  const key = await crypto.subtle.importKey("raw", hexToBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytesToHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(fields)))));
}

function configured(env) {
  return env.DB && typeof env.APP_ORIGIN === "string" && env.APP_ORIGIN.startsWith("https://") &&
    typeof env.AUTH_HMAC_SECRET === "string" && env.AUTH_HMAC_SECRET.length >= 32 && env.AUTH_HMAC_SECRET.length <= 512 &&
    /^[a-f0-9]{64}$/i.test(env.PHONE_EMAIL_CODE_HMAC_SECRET ?? "") &&
    typeof env.GMAIL_APP_PASSWORD === "string";
}

function validOrigin(request, env) {
  const url = new URL(request.url);
  return url.protocol === "https:" && url.origin === env.APP_ORIGIN &&
    request.headers.get("Origin") === env.APP_ORIGIN;
}

async function readBody(request, maximum = 2048) {
  try {
    const bytes = await readBoundedBody(request, maximum);
    if (!bytes || request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

export function readOwnerSessionCookie(header) {
  const matches = (header ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith("__Host-safaqat_owner_session="));
  const token = matches.length === 1 ? matches[0].slice("__Host-safaqat_owner_session=".length) : "";
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function writeOwnerSessionCookie(token, now, expiresAt) {
  if (!/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(now) || expiresAt <= now) throw new TypeError("invalid owner session");
  return `__Host-safaqat_owner_session=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${expiresAt - now}`;
}

function clearOwnerSessionCookie() {
  return "__Host-safaqat_owner_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0";
}

export async function findActiveOwnerSession(database, token, now) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(now)) return null;
  return database.prepare(`
    SELECT account.administrator_id AS administratorId, account.email, session.token_digest AS tokenDigest,
      account.membership_number AS membershipNumber,
      CASE WHEN account.smtp_test_enabled = 1 AND account.smtp_test_expires_at > ?2 THEN 1 ELSE 0 END AS smtpTestAvailable,
      session.expires_at AS expiresAt,
      session.mfa_verified_at AS mfaVerifiedAt,
      CASE WHEN security.rotation_required = 0 THEN 0 ELSE 1 END AS mfaRotationRequired
    FROM administrator_owner_session AS session
    JOIN administrator_owner AS account ON account.administrator_id = session.administrator_id
    LEFT JOIN administrator_owner_mfa_state AS security ON security.administrator_id = account.administrator_id
    WHERE session.token_digest = ?1 AND session.issued_at <= ?2 AND session.expires_at > ?2
      AND session.revoked_at IS NULL AND session.mfa_verified_at IS NOT NULL
  `).bind(await digest(token), now).first();
}

function base32(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0;
  let bits = 0;
  let output = "";
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(buffer << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0;
  let bits = 0;
  const bytes = [];
  for (const character of value) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new TypeError("invalid TOTP secret");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(bytes);
}

function equalCode(left, right) {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

export async function calculateTotp(secret, step) {
  const key = await crypto.subtle.importKey("raw", decodeBase32(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(step));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 15;
  const binary = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(binary % 1000000).padStart(6, "0");
}

export async function matchTotp(secret, suppliedCode, now, lastStep = -1) {
  if (!/^[0-9]{6}$/.test(suppliedCode) || !Number.isSafeInteger(now)) return null;
  const currentStep = Math.floor(now / 30);
  for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
    if (step > lastStep && equalCode(await calculateTotp(secret, step), suppliedCode)) return step;
  }
  return null;
}

async function deriveEncryptionKey(env, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(env.AUTH_HMAC_SECRET), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: encoder.encode("SAFAQAT owner TOTP encryption v1") },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function encryptTotpSecret(env, secret) {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveEncryptionKey(env, salt);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(secret)));
  return { ciphertext: bytesToHex(ciphertext), iv: bytesToHex(iv), salt: bytesToHex(salt) };
}

async function decryptTotpSecret(env, record) {
  const key = await deriveEncryptionKey(env, hexToBytes(record.mfa_secret_salt));
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: hexToBytes(record.mfa_secret_iv) }, key,
    hexToBytes(record.mfa_secret_ciphertext));
  return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
}

function ownerSecretReady(env) {
  return typeof env.AUTH_HMAC_SECRET === "string" && env.AUTH_HMAC_SECRET.length >= 32 && env.AUTH_HMAC_SECRET.length <= 512 &&
    /^[a-f0-9]{64}$/i.test(env.PHONE_EMAIL_CODE_HMAC_SECRET ?? "");
}

async function issueSession(env, now) {
  const token = randomHex();
  const tokenDigest = await digest(token);
  const expiresAt = now + sessionLifetime;
  const inserted = await env.DB.prepare(`INSERT INTO administrator_owner_session
    (token_digest, administrator_id, issued_at, mfa_verified_at, expires_at)
    SELECT ?1, administrator_id, ?2, ?2, ?3 FROM administrator_owner WHERE administrator_id = '000000'
    RETURNING token_digest`).bind(tokenDigest, now, expiresAt).first();
  return inserted ? { token, expiresAt } : null;
}

async function sendBootstrapMessage(env, token, delivery) {
  const link = `${env.APP_ORIGIN}/owner/bootstrap/#${token}`;
  const html = `<div style="margin:0;background:#260830;padding:32px 12px;color:#fff;font-family:Arial,sans-serif"><div style="max-width:520px;margin:auto;border:2px solid #d7ad53;border-radius:20px;padding:24px;background:#32103d;text-align:center"><div style="color:#e9c46a;font-size:20px;font-weight:bold">SAFAQAT · صفقات</div><h1 style="font-size:22px">Owner account setup</h1><p>Open this secure one-time link to verify the official owner email and enroll an authenticator app.</p><p>Reserved owner membership number: <strong>000000</strong></p><p><a href="${link}" style="display:inline-block;background:#e9c46a;color:#2b1035;padding:14px 22px;border-radius:12px;text-decoration:none;font-weight:bold">Continue secure setup · متابعة الإعداد الآمن</a></p><p>This link expires in 10 minutes and works once. If you did not request it, ignore this message.</p></div></div>`;
  return delivery(env, { email: OWNER_EMAIL, subject: "SAFAQAT | Secure owner account setup",
    text: `Open the secure owner setup link: ${link}\nThe link expires in 10 minutes and works once. Owner membership number: 000000.`,
    html, messageId: crypto.randomUUID() });
}

async function startBootstrap(env, body, now, delivery) {
  if (!ownerSecretReady(env) || !env.GMAIL_APP_PASSWORD || !env.DB) return json(503, { error: "owner_setup_unavailable" });
  if (body.email !== OWNER_EMAIL || body.membershipNumber !== OWNER_MEMBERSHIP_NUMBER || Object.keys(body).length !== 2) {
    return json(200, { accepted: true });
  }
  const digestEmail = await hmac(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["owner-bootstrap", OWNER_EMAIL]);
  const previous = await env.DB.prepare(`SELECT created_at, expires_at, claimed_at, consumed_at
    FROM administrator_owner_bootstrap WHERE id = '000000'`).bind().first();
  if (previous?.claimed_at !== null && previous?.claimed_at !== undefined) {
    return json(409, { error: "owner_setup_in_progress", deliveryStatus: "setup_in_progress" });
  }
  if (previous && now < previous.created_at + 60) {
    return json(429, { error: "owner_setup_cooldown", deliveryStatus: "cooldown",
      retryAfterSeconds: previous.created_at + 60 - now });
  }
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_issue", subjectDigest: digestEmail, now, windowSeconds: 3600, limit: 5 })) {
    return json(429, { error: "owner_setup_rate_limited", deliveryStatus: "rate_limited",
      retryAfterSeconds: 3600 - (now % 3600) });
  }
  const token = randomHex();
  const tokenDigest = await digest(token);
  const deliveryId = randomHex(16);
  const saved = await env.DB.prepare(`INSERT INTO administrator_owner_bootstrap
      (id, email, membership_number, token_digest, created_at, expires_at)
    SELECT '000000', ?1, '000000', ?2, ?3, ?4
    WHERE NOT EXISTS (SELECT 1 FROM administrator_owner)
    ON CONFLICT(id) DO UPDATE SET email = excluded.email, membership_number = excluded.membership_number,
      token_digest = excluded.token_digest, created_at = excluded.created_at, expires_at = excluded.expires_at,
      claimed_at = NULL, mfa_secret_ciphertext = NULL, mfa_secret_iv = NULL, mfa_secret_salt = NULL, consumed_at = NULL
    WHERE administrator_owner_bootstrap.created_at <= ?3 - 60
      AND administrator_owner_bootstrap.claimed_at IS NULL
    RETURNING id`).bind(OWNER_EMAIL, tokenDigest, now, now + bootstrapLifetime).first();
  if (!saved) {
    const latest = await env.DB.prepare("SELECT created_at, claimed_at FROM administrator_owner_bootstrap WHERE id = '000000'").bind().first();
    if (latest?.claimed_at !== null && latest?.claimed_at !== undefined) {
      return json(409, { error: "owner_setup_in_progress", deliveryStatus: "setup_in_progress" });
    }
    return json(429, { error: "owner_setup_cooldown", deliveryStatus: "cooldown",
      retryAfterSeconds: Math.max(1, (latest?.created_at ?? now) + 60 - now) });
  }
  await env.DB.prepare(`INSERT INTO administrator_owner_bootstrap_delivery_attempt
    (delivery_id, bootstrap_id, requested_at, outcome) VALUES (?1, '000000', ?2, 'pending')`)
    .bind(deliveryId, now).run();
  let sent = false;
  try { sent = await sendBootstrapMessage(env, token, delivery); } catch { sent = false; }
  if (!sent) {
    await env.DB.prepare("UPDATE administrator_owner_bootstrap SET token_digest = NULL, consumed_at = ?1 WHERE id = '000000' AND token_digest = ?2")
      .bind(now, tokenDigest).run();
    await env.DB.prepare(`UPDATE administrator_owner_bootstrap_delivery_attempt
      SET outcome = 'failed', failure_stage = 'smtp_delivery', completed_at = ?1 WHERE delivery_id = ?2`)
      .bind(now, deliveryId).run();
    return json(502, { error: "owner_setup_delivery_failed", deliveryStatus: "failed", retryAfterSeconds: 60 });
  }
  await env.DB.prepare(`UPDATE administrator_owner_bootstrap_delivery_attempt
    SET outcome = 'smtp_accepted', completed_at = ?1 WHERE delivery_id = ?2`)
    .bind(now, deliveryId).run();
  return json(200, { accepted: true, deliveryStatus: "smtp_accepted", retryAfterSeconds: 60 });
}

async function prepareBootstrap(env, body, now) {
  if (Object.keys(body).length !== 1 || !/^[a-f0-9]{64}$/.test(body.token ?? "")) return json(400, { error: "invalid_request" });
  const tokenDigest = await digest(body.token);
  const record = await env.DB.prepare(`SELECT token_digest FROM administrator_owner_bootstrap
    WHERE id = '000000' AND token_digest = ?1 AND expires_at > ?2 AND consumed_at IS NULL
      AND claimed_at IS NULL AND mfa_secret_ciphertext IS NULL`).bind(tokenDigest, now).first();
  if (!record) return json(410, { error: "bootstrap_link_invalid" });
  const raw = new Uint8Array(20);
  crypto.getRandomValues(raw);
  const secret = base32(raw);
  const encrypted = await encryptTotpSecret(env, secret);
  const claimed = await env.DB.prepare(`UPDATE administrator_owner_bootstrap SET claimed_at = ?1,
      mfa_secret_ciphertext = ?2, mfa_secret_iv = ?3, mfa_secret_salt = ?4
    WHERE id = '000000' AND token_digest = ?5 AND expires_at > ?1 AND consumed_at IS NULL
      AND claimed_at IS NULL AND mfa_secret_ciphertext IS NULL RETURNING id`)
    .bind(now, encrypted.ciphertext, encrypted.iv, encrypted.salt, tokenDigest).first();
  if (!claimed) return json(410, { error: "bootstrap_link_invalid" });
  const label = encodeURIComponent(`SAFAQAT owner (${OWNER_EMAIL})`);
  const otpAuthUri = `otpauth://totp/${label}?secret=${secret}&issuer=SAFAQAT&algorithm=SHA1&digits=6&period=30`;
  return json(200, { otpAuthUri, secret, expiresAt: now + bootstrapLifetime });
}

async function completeBootstrap(request, env, body, now) {
  if (Object.keys(body).length !== 2 || !/^[a-f0-9]{64}$/.test(body.token ?? "") || !/^[0-9]{6}$/.test(body.code ?? "")) {
    return json(400, { error: "invalid_request" });
  }
  const tokenDigest = await digest(body.token);
  const record = await env.DB.prepare(`SELECT mfa_secret_ciphertext, mfa_secret_iv, mfa_secret_salt FROM administrator_owner_bootstrap
    WHERE id = '000000' AND token_digest = ?1 AND expires_at > ?2 AND consumed_at IS NULL
      AND claimed_at IS NOT NULL AND mfa_secret_ciphertext IS NOT NULL`).bind(tokenDigest, now).first();
  if (!record) return json(410, { error: "bootstrap_link_invalid" });
  const secret = await decryptTotpSecret(env, record);
  const step = await matchTotp(secret, body.code, now);
  if (step === null) return json(401, { error: "mfa_verification_failed" });
  const consumedStatement = env.DB.prepare(`UPDATE administrator_owner_bootstrap SET consumed_at = ?1, token_digest = NULL,
      mfa_secret_ciphertext = NULL, mfa_secret_iv = NULL, mfa_secret_salt = NULL
    WHERE id = '000000' AND token_digest = ?2 AND expires_at > ?1 AND consumed_at IS NULL
      AND claimed_at IS NOT NULL RETURNING id`).bind(now, tokenDigest);
  const encrypted = { ciphertext: record.mfa_secret_ciphertext, iv: record.mfa_secret_iv, salt: record.mfa_secret_salt };
  const createStatement = env.DB.prepare(`INSERT INTO administrator_owner
      (administrator_id, membership_number, email, email_verified_at, mfa_secret_ciphertext, mfa_secret_iv,
       mfa_secret_salt, mfa_last_step, smtp_test_enabled, smtp_test_expires_at, created_at)
    SELECT '000000', '000000', ?1, ?2, ?3, ?4, ?5, ?6, 1, ?2 + 3600, ?2
    FROM administrator_owner_bootstrap
    WHERE NOT EXISTS (SELECT 1 FROM administrator_owner)
      AND id = '000000' AND consumed_at = ?2
    RETURNING administrator_id`).bind(OWNER_EMAIL, now, encrypted.ciphertext, encrypted.iv, encrypted.salt, step);
  const results = await env.DB.batch([consumedStatement, createStatement]);
  if (!results[0]?.results?.length) return json(410, { error: "bootstrap_link_invalid" });
  if (!results[1]?.results?.length) return json(409, { error: "owner_already_provisioned" });
  const permissions = ["subscriber_search", "identity_search", "archive_read", "support_write", "account_suspend"];
  await env.DB.batch([
    ...permissions.map(permission => env.DB.prepare("INSERT INTO administrator_permission(administrator_id, permission) VALUES ('000000', ?1)").bind(permission)),
    env.DB.prepare("INSERT INTO administrator_owner_audit_event(id, administrator_id, action, result, occurred_at) VALUES (?1, '000000', 'bootstrap_completed', 'success', ?2)").bind(crypto.randomUUID(), now),
    env.DB.prepare(`INSERT INTO administrator_owner_mfa_state(administrator_id, rotation_required)
      SELECT administrator_id, 1 FROM administrator_owner WHERE administrator_id = '000000' AND 1
      ON CONFLICT(administrator_id) DO NOTHING`).bind(),
  ]);
  const session = await issueSession(env, now);
  if (!session) return json(500, { error: "owner_session_unavailable" });
  return json(200, { authenticated: true, email: OWNER_EMAIL, membershipNumber: OWNER_MEMBERSHIP_NUMBER,
    smtpTestAvailable: true }, [writeOwnerSessionCookie(session.token, now, session.expiresAt)]);
}

async function startLogin(env, body, now, delivery) {
  if (!ownerSecretReady(env) || !env.GMAIL_APP_PASSWORD || !env.DB || body.email !== OWNER_EMAIL || Object.keys(body).length !== 1) {
    return json(200, { accepted: true });
  }
  const emailDigest = await hmac(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["owner-login", OWNER_EMAIL]);
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_issue", subjectDigest: emailDigest, now, windowSeconds: 3600, limit: 5 })) {
    return json(200, { accepted: true });
  }
  const id = crypto.randomUUID();
  const code = randomCode();
  const codeDigest = await hmac(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["owner-login-code", id, OWNER_EMAIL, code]);
  await env.DB.prepare("DELETE FROM administrator_owner_login_challenge WHERE expires_at <= ?1 OR consumed_at IS NOT NULL").bind(now).run();
  const inserted = await env.DB.prepare(`INSERT INTO administrator_owner_login_challenge(id, code_digest, created_at, expires_at)
    SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM administrator_owner WHERE administrator_id = '000000')
    RETURNING id`).bind(id, codeDigest, now, now + otpLifetime).first();
  if (!inserted) return json(200, { accepted: true });
  let sent = false;
  try { sent = await delivery(env, { email: OWNER_EMAIL, code, id }); } catch { sent = false; }
  if (!sent) {
    await env.DB.prepare("UPDATE administrator_owner_login_challenge SET consumed_at = ?1 WHERE id = ?2").bind(now, id).run();
    return json(502, { error: "owner_login_delivery_failed" });
  }
  return json(200, { accepted: true, challengeId: id, expiresIn: otpLifetime });
}

async function verifyLogin(env, body, now) {
  if (Object.keys(body).length !== 3 || !/^[a-f0-9-]{36}$/.test(body.challengeId ?? "") ||
      !/^[0-9]{6}$/.test(body.emailCode ?? "") || !/^[0-9]{6}$/.test(body.mfaCode ?? "")) {
    return json(400, { error: "invalid_request" });
  }
  const challenge = await env.DB.prepare(`SELECT id, code_digest FROM administrator_owner_login_challenge
    WHERE id = ?1 AND expires_at > ?2 AND consumed_at IS NULL`).bind(body.challengeId, now).first();
  if (!challenge) return json(410, { error: "owner_login_expired" });
  const attemptDigest = await hmac(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["owner-login-verify", challenge.id]);
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_verify", subjectDigest: attemptDigest,
    now, windowSeconds: otpLifetime, limit: 5 })) return json(429, { error: "owner_authentication_rate_limited" });
  const expected = await hmac(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["owner-login-code", challenge.id, OWNER_EMAIL, body.emailCode]);
  if (!equalCode(expected, challenge.code_digest)) return json(401, { error: "owner_authentication_failed" });
  const account = await env.DB.prepare(`SELECT mfa_secret_ciphertext, mfa_secret_iv, mfa_secret_salt, mfa_last_step,
      smtp_test_enabled, smtp_test_expires_at
    FROM administrator_owner WHERE administrator_id = '000000'`).bind().first();
  if (!account) return json(401, { error: "owner_authentication_failed" });
  const secret = await decryptTotpSecret(env, account);
  const step = await matchTotp(secret, body.mfaCode, now, account.mfa_last_step);
  if (step === null) return json(401, { error: "owner_authentication_failed" });
  const updated = await env.DB.prepare("UPDATE administrator_owner SET mfa_last_step = ?1 WHERE administrator_id = '000000' AND mfa_last_step < ?1 RETURNING administrator_id")
    .bind(step).first();
  if (!updated) return json(409, { error: "mfa_code_replayed" });
  const consumed = await env.DB.prepare(`UPDATE administrator_owner_login_challenge SET consumed_at = ?1
    WHERE id = ?2 AND code_digest = ?3 AND consumed_at IS NULL AND expires_at > ?1 RETURNING id`)
    .bind(now, challenge.id, challenge.code_digest).first();
  if (!consumed) return json(410, { error: "owner_login_expired" });
  const session = await issueSession(env, now);
  if (!session) return json(500, { error: "owner_session_unavailable" });
  await env.DB.prepare("INSERT INTO administrator_owner_audit_event(id, administrator_id, action, result, occurred_at) VALUES (?1, '000000', 'login_completed', 'success', ?2)")
    .bind(crypto.randomUUID(), now).run();
  const owner = await env.DB.prepare("SELECT smtp_test_enabled, smtp_test_expires_at FROM administrator_owner WHERE administrator_id = '000000'").bind().first();
  return json(200, { authenticated: true, email: OWNER_EMAIL, membershipNumber: OWNER_MEMBERSHIP_NUMBER,
    smtpTestAvailable: Boolean(owner?.smtp_test_enabled && owner?.smtp_test_expires_at > now) },
    [writeOwnerSessionCookie(session.token, now, session.expiresAt)]);
}

async function ownerDashboard(env, actor) {
  const state = await env.DB.prepare(`SELECT rotation_required, rotated_at FROM administrator_owner_mfa_state
    WHERE administrator_id = '000000'`).bind().first();
  const administrationEnabled = actor.mfaRotationRequired === 0 && state?.rotation_required === 0;
  return json(200, {
    owner: { membershipNumber: actor.membershipNumber, sessionVerified: true, mfaVerified: Boolean(actor.mfaVerifiedAt) },
    system: { api: "reachable", database: "reachable" },
    security: { mfaRotationRequired: !state || state.rotation_required !== 0,
      mfaRotationCompletedAt: state?.rotated_at ?? null },
    sections: {
      subscribers: administrationEnabled, permissions: administrationEnabled, statistics: administrationEnabled,
      security: administrationEnabled, settings: administrationEnabled, catalog: administrationEnabled, storage: administrationEnabled,
    },
    features: { testFixtures: administrationEnabled && ownerTestFixturesEnabled(env) },
  });
}

async function startMfaRotation(request, env, body, now) {
  if (Object.keys(body).length !== 1 || !/^[0-9]{6}$/.test(body.currentMfaCode ?? "")) {
    return json(400, { error: "invalid_request" });
  }
  const actor = await findActiveOwnerSession(env.DB, readOwnerSessionCookie(request.headers.get("Cookie")), now);
  if (!actor || actor.email.toLowerCase() !== OWNER_EMAIL) return json(401, { error: "owner_mfa_session_required" });
  const account = await env.DB.prepare(`SELECT mfa_secret_ciphertext, mfa_secret_iv, mfa_secret_salt, mfa_last_step
    FROM administrator_owner WHERE administrator_id = '000000'`).bind().first();
  if (!account) return json(401, { error: "owner_mfa_session_required" });
  const attemptSubject = await hmac(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["owner-mfa-rotation", OWNER_EMAIL]);
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_verify", subjectDigest: attemptSubject,
    now, windowSeconds: 600, limit: 5 })) return json(429, { error: "owner_authentication_rate_limited" });
  const currentSecret = await decryptTotpSecret(env, account);
  const currentStep = await matchTotp(currentSecret, body.currentMfaCode, now, account.mfa_last_step);
  if (currentStep === null) return json(401, { error: "owner_authentication_failed" });

  const secret = base32(crypto.getRandomValues(new Uint8Array(20)));
  const encrypted = await encryptTotpSecret(env, secret);
  const claimedStep = await env.DB.prepare(`UPDATE administrator_owner SET mfa_last_step = ?1
    WHERE administrator_id = '000000' AND mfa_last_step < ?1 RETURNING administrator_id`)
    .bind(currentStep).first();
  if (!claimedStep) return json(409, { error: "mfa_rotation_unavailable" });
  const saved = await env.DB.batch([
    env.DB.prepare(`INSERT INTO administrator_owner_mfa_state
      (administrator_id, rotation_required, pending_secret_ciphertext, pending_secret_iv, pending_secret_salt,
       pending_started_at, pending_expires_at, rotated_at)
      SELECT '000000', 1, ?1, ?2, ?3, ?4, ?5, NULL WHERE EXISTS (
        SELECT 1 FROM administrator_owner WHERE administrator_id = '000000' AND mfa_last_step = ?6)
      ON CONFLICT(administrator_id) DO UPDATE SET rotation_required = 1,
        pending_secret_ciphertext = excluded.pending_secret_ciphertext,
        pending_secret_iv = excluded.pending_secret_iv, pending_secret_salt = excluded.pending_secret_salt,
        pending_started_at = excluded.pending_started_at, pending_expires_at = excluded.pending_expires_at,
        rotated_at = NULL
      RETURNING administrator_id`).bind(encrypted.ciphertext, encrypted.iv, encrypted.salt, now, now + 600, currentStep),
    env.DB.prepare(`INSERT INTO administrator_owner_security_audit(id, administrator_id, action, occurred_at, result)
      SELECT ?1, '000000', 'mfa_rotation_started', ?2, 'success' WHERE EXISTS (
        SELECT 1 FROM administrator_owner_mfa_state WHERE administrator_id = '000000' AND pending_started_at = ?2)`)
      .bind(crypto.randomUUID(), now),
  ]);
  if (!saved[0]?.results?.length) return json(409, { error: "mfa_rotation_unavailable" });
  const label = encodeURIComponent(`${OWNER_EMAIL} (SAFAQAT owner)`);
  const otpAuthUri = `otpauth://totp/${label}?secret=${secret}&issuer=SAFAQAT&algorithm=SHA1&digits=6&period=30`;
  return json(200, { pending: true, secret, otpAuthUri, expiresAt: now + 600 });
}

async function confirmMfaRotation(request, env, body, now) {
  if (Object.keys(body).length !== 1 || !/^[0-9]{6}$/.test(body.newMfaCode ?? "")) {
    return json(400, { error: "invalid_request" });
  }
  const actor = await findActiveOwnerSession(env.DB, readOwnerSessionCookie(request.headers.get("Cookie")), now);
  if (!actor || actor.email.toLowerCase() !== OWNER_EMAIL) return json(401, { error: "owner_mfa_session_required" });
  const pending = await env.DB.prepare(`SELECT pending_secret_ciphertext, pending_secret_iv, pending_secret_salt,
      pending_started_at, pending_expires_at
    FROM administrator_owner_mfa_state WHERE administrator_id = '000000' AND rotation_required = 1
      AND pending_secret_ciphertext IS NOT NULL AND pending_expires_at > ?1`).bind(now).first();
  if (!pending) return json(410, { error: "mfa_rotation_expired" });
  const secret = await decryptTotpSecret(env, {
    mfa_secret_ciphertext: pending.pending_secret_ciphertext,
    mfa_secret_iv: pending.pending_secret_iv,
    mfa_secret_salt: pending.pending_secret_salt,
  });
  const step = await matchTotp(secret, body.newMfaCode, now, -1);
  if (step === null) return json(401, { error: "mfa_rotation_code_invalid" });

  const token = randomHex();
  const tokenDigest = await digest(token);
  const expiresAt = now + sessionLifetime;
  const rotated = await env.DB.batch([
    env.DB.prepare(`UPDATE administrator_owner SET mfa_secret_ciphertext = ?1, mfa_secret_iv = ?2,
      mfa_secret_salt = ?3, mfa_last_step = max(mfa_last_step, ?4)
      WHERE administrator_id = '000000' AND EXISTS (
        SELECT 1 FROM administrator_owner_mfa_state WHERE administrator_id = '000000' AND rotation_required = 1
          AND pending_started_at = ?5 AND pending_expires_at > ?6)
      RETURNING administrator_id`).bind(pending.pending_secret_ciphertext, pending.pending_secret_iv,
      pending.pending_secret_salt, step, pending.pending_started_at, now),
    env.DB.prepare(`UPDATE administrator_owner_mfa_state SET rotation_required = 0,
      pending_secret_ciphertext = NULL, pending_secret_iv = NULL, pending_secret_salt = NULL,
      pending_started_at = NULL, pending_expires_at = NULL, rotated_at = ?1
      WHERE administrator_id = '000000' AND rotation_required = 1 AND pending_started_at = ?2
        AND pending_expires_at > ?1 AND EXISTS (
          SELECT 1 FROM administrator_owner WHERE administrator_id = '000000'
            AND mfa_secret_ciphertext = ?3 AND mfa_secret_iv = ?4 AND mfa_secret_salt = ?5)
      RETURNING administrator_id`).bind(now, pending.pending_started_at, pending.pending_secret_ciphertext,
      pending.pending_secret_iv, pending.pending_secret_salt),
    env.DB.prepare(`UPDATE administrator_owner_session SET revoked_at = ?1
      WHERE administrator_id = '000000' AND revoked_at IS NULL AND EXISTS (
        SELECT 1 FROM administrator_owner_mfa_state WHERE administrator_id = '000000'
          AND rotation_required = 0 AND rotated_at = ?1)`).bind(now),
    env.DB.prepare(`INSERT INTO administrator_owner_session
      (token_digest, administrator_id, issued_at, mfa_verified_at, expires_at)
      SELECT ?1, administrator_id, ?2, ?2, ?3 FROM administrator_owner
      WHERE administrator_id = '000000' AND EXISTS (
        SELECT 1 FROM administrator_owner_mfa_state WHERE administrator_id = '000000'
          AND rotation_required = 0 AND rotated_at = ?2)
      RETURNING token_digest`).bind(tokenDigest, now, expiresAt),
    env.DB.prepare(`INSERT INTO administrator_owner_security_audit(id, administrator_id, action, occurred_at, result)
      SELECT ?1, '000000', 'mfa_rotation_completed', ?2, 'success' WHERE EXISTS (
        SELECT 1 FROM administrator_owner_mfa_state WHERE administrator_id = '000000'
          AND rotation_required = 0 AND rotated_at = ?2)`).bind(crypto.randomUUID(), now),
  ]);
  if (!rotated[0]?.results?.length || !rotated[1]?.results?.length || !rotated[3]?.results?.length) {
    return json(409, { error: "mfa_rotation_unavailable" });
  }
  return json(200, { rotated: true, membershipNumber: OWNER_MEMBERSHIP_NUMBER },
    [writeOwnerSessionCookie(token, now, expiresAt)]);
}

export async function handleOwnerAuthentication(request, env, {
  clock = () => Math.floor(Date.now() / 1000), bootstrapDelivery = sendGmailSmtpMessage,
  emailDelivery = sendRegistrationEmailVerification,
} = {}) {
  if (!configured(env)) return json(503, { error: "owner_authentication_unavailable" });
  const url = new URL(request.url);
  const sameOriginUrl = url.protocol === "https:" && url.origin === env.APP_ORIGIN;
  const isSessionRead = request.method === "GET" && ["/api/owner/session", "/api/owner/dashboard"].includes(url.pathname);
  if (!sameOriginUrl || url.search || (request.headers.has("Origin") && request.headers.get("Origin") !== env.APP_ORIGIN) ||
      (!isSessionRead && request.headers.get("Origin") !== env.APP_ORIGIN)) return json(403, { error: "origin_denied" });
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) return json(503, { error: "owner_authentication_unavailable" });
  if (request.method === "GET" && url.pathname === "/api/owner/session") {
    const actor = await findActiveOwnerSession(env.DB, readOwnerSessionCookie(request.headers.get("Cookie")), now);
    return actor ? json(200, { authenticated: true, email: actor.email, membershipNumber: actor.membershipNumber,
      mfaRotationRequired: Boolean(actor.mfaRotationRequired), smtpTestAvailable: Boolean(actor.smtpTestAvailable),
      expiresAt: actor.expiresAt }) : json(401, { error: "authentication_required" });
  }
  if (request.method === "GET" && url.pathname === "/api/owner/dashboard") {
    const actor = await findActiveOwnerSession(env.DB, readOwnerSessionCookie(request.headers.get("Cookie")), now);
    return actor ? ownerDashboard(env, actor) : json(401, { error: "authentication_required" });
  }
  if (request.method === "POST" && url.pathname === "/api/owner/logout") {
    if (!validOrigin(request, env)) return json(403, { error: "origin_denied" });
    const token = readOwnerSessionCookie(request.headers.get("Cookie"));
    const row = token && await env.DB.prepare("UPDATE administrator_owner_session SET revoked_at = ?1 WHERE token_digest = ?2 AND revoked_at IS NULL RETURNING administrator_id")
      .bind(now, await digest(token)).first();
    if (row) await env.DB.prepare("INSERT INTO administrator_owner_audit_event(id, administrator_id, action, result, occurred_at) VALUES (?1, '000000', 'logout', 'success', ?2)")
      .bind(crypto.randomUUID(), now).run();
    return json(200, { signedOut: true }, [clearOwnerSessionCookie()]);
  }
  if (request.method !== "POST" || request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json(405, { error: "method_not_allowed" });
  }
  const body = await readBody(request);
  if (!body) return json(400, { error: "invalid_request" });
  if (url.pathname === "/api/owner/mfa-rotation/start") return startMfaRotation(request, env, body, now);
  if (url.pathname === "/api/owner/mfa-rotation/confirm") return confirmMfaRotation(request, env, body, now);
  if (url.pathname === "/api/owner/bootstrap/start") return startBootstrap(env, body, now, bootstrapDelivery);
  if (url.pathname === "/api/owner/bootstrap/prepare") return prepareBootstrap(env, body, now);
  if (url.pathname === "/api/owner/bootstrap/complete") return completeBootstrap(request, env, body, now);
  if (url.pathname === "/api/owner/auth/start") return startLogin(env, body, now, emailDelivery);
  if (url.pathname === "/api/owner/auth/verify") return verifyLogin(env, body, now);
  return json(404, { error: "not_found" });
}
