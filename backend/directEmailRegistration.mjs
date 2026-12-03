import { approvedVersions } from "./googleRegistrationSubmission.mjs";
import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { digestSessionToken } from "./sessions.mjs";
import { googleRegistrationCookie, readGoogleRegistrationCookie } from "./googleRegistration.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { phoneEmailDeliveryConfigured, sendRegistrationEmailVerification } from "./providers/phoneAuthorizationEmail.mjs";

const roles = new Set(["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"]);
const legacyRoles = new Set(["consumer", "merchant", "supplier", "courier"]);
const lifetime = 120;
const cookieLifetime = 1800;
const encoder = new TextEncoder();

function json(status, body, cookie) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json(body, { status, headers });
}

async function readBody(request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return null;
  try {
    const bytes = await readBoundedBody(request, 1024);
    return bytes ? JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) : null;
  } catch { return null; }
}

function randomHex(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sign(secret, fields) {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(secret.match(/../g), pair => parseInt(pair, 16)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const result = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(fields))));
  return Array.from(result, value => value.toString(16).padStart(2, "0")).join("");
}

function randomCode() {
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= 4294000000);
  return String(value[0] % 1000000).padStart(6, "0");
}

function emailValue(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)
    ? value.trim().toLowerCase() : null;
}

function featureReady(env) {
  return env.GOOGLE_REGISTRATION_REQUIRED !== "true" && env.DIRECT_EMAIL_REGISTRATION_ENABLED === "true" && env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED === "true" &&
    Boolean(approvedVersions(env)) && phoneEmailDeliveryConfigured(env) && env.DB;
}

export async function handleDirectEmailRegistration(request, env, { clock = () => Math.floor(Date.now() / 1000), delivery = sendRegistrationEmailVerification } = {}) {
  const url = new URL(request.url);
  if (!env.APP_ORIGIN || url.protocol !== "https:" || url.origin !== env.APP_ORIGIN) return json(403, { error: "origin_denied" });
  if (!featureReady(env)) return json(503, { error: "registration_disabled" });
  const origin = request.headers.get("Origin");
  if (origin && origin !== env.APP_ORIGIN) return json(403, { error: "origin_denied" });

  const now = clock();
  const path = url.pathname;
  if (url.search) return json(404, { error: "not_found" });
  if (path.endsWith("/config")) {
    if (request.method !== "GET") return json(405, { error: "method_not_allowed" });
    return json(200, { enrollmentEnabled: true, deliveryReady: true });
  }
  const action = path.slice("/api/auth/email/registration/".length);
  if (!["start", "confirm", "status"].includes(action)) return json(404, { error: "not_found" });
  if (request.method !== (action === "status" ? "GET" : "POST")) return json(405, { error: "method_not_allowed" });
  if (action !== "status" && origin !== env.APP_ORIGIN) return json(403, { error: "origin_denied" });

  const cookieToken = readGoogleRegistrationCookie(request);
  const digest = cookieToken ? await digestSessionToken(cookieToken) : null;
  if (action === "status") {
    if (!digest) return json(200, { state: "unverified" });
    const flow = await env.DB.prepare(`SELECT verified_email, coalesce(draft_role, registration_role) AS role, expires_at, auth_method
      FROM subscriber_google_flow WHERE browser_digest = ?1 AND expires_at > ?2 AND auth_method = 'email' AND verified_subject IS NOT NULL`)
      .bind(digest, now).first();
    if (flow) return json(200, { state: "verified", email: flow.verified_email, role: flow.role,
      expiresIn: flow.expires_at - now, authMethod: flow.auth_method });
    const challenge = await env.DB.prepare(`SELECT id, email, role, expires_at, sent_at FROM subscriber_email_registration_challenge
      WHERE browser_digest = ?1 AND expires_at > ?2 AND consumed_at IS NULL`).bind(digest, now).first();
    return json(200, challenge ? { state: "pending", id: challenge.id, email: challenge.email,
      role: challenge.role, expiresAt: challenge.expires_at, deliveryReady: challenge.sent_at !== null } : { state: "unverified" });
  }

  const input = await readBody(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) return json(400, { error: "invalid_request" });
  const secret = env.PHONE_EMAIL_CODE_HMAC_SECRET;
  if (action === "start") {
    if (Object.keys(input).length !== 2) return json(400, { error: "invalid_request" });
    const email = emailValue(input.email);
    const role = input.role;
    if (!email || !roles.has(role)) return json(400, { error: "invalid_registration_details" });
    const limiter = await sign(secret, ["direct-email-issue", email]);
    if (!await reserveAuthAttempt(env.DB, { action: "challenge_issue", subjectDigest: limiter, now, windowSeconds: 3600, limit: 5 })) {
      return json(429, { error: "email_rate_limited" });
    }
    const id = crypto.randomUUID();
    const token = randomHex();
    const flowDigest = await digestSessionToken(token);
    const code = randomCode();
    const codeDigest = await sign(secret, ["direct-email-code", id, email, role, code]);
    const collision = await env.DB.prepare(`SELECT 1 FROM subscriber WHERE lower(email) = ?1 UNION ALL
      SELECT 1 FROM subscriber_google_registration_submission WHERE lower(email) = ?1 LIMIT 1`).bind(email).first();
    await env.DB.prepare("DELETE FROM subscriber_email_registration_challenge WHERE expires_at <= ?1 OR consumed_at IS NOT NULL").bind(now).run();
    await env.DB.prepare(`INSERT INTO subscriber_google_flow
      (browser_digest, state_digest, nonce, verifier, verified_subject, expires_at, registration_role, draft_role, auth_method)
      VALUES (?1, ?2, ?3, NULL, NULL, ?4, ?5, ?6, 'email')
      ON CONFLICT(browser_digest) DO UPDATE SET state_digest = excluded.state_digest, nonce = excluded.nonce,
      verifier = NULL, verified_subject = NULL, verified_email = NULL, email_authorized_phone = NULL,
      expires_at = excluded.expires_at, registration_role = excluded.registration_role,
      draft_role = excluded.draft_role, auth_method = 'email'`).bind(flowDigest,
      await sign(secret, ["direct-email-state", id]), randomHex(), now + cookieLifetime,
      legacyRoles.has(role) ? role : null, role).run();
    await env.DB.prepare(`INSERT INTO subscriber_email_registration_challenge
      (browser_digest, id, email, role, code_digest, created_at, expires_at, sent_at, consumed_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL)
      ON CONFLICT(browser_digest) DO UPDATE SET id = excluded.id, email = excluded.email, role = excluded.role,
      code_digest = excluded.code_digest, attempts = 0, created_at = excluded.created_at,
      expires_at = excluded.expires_at, sent_at = NULL, consumed_at = NULL`)
      .bind(flowDigest, id, email, role, codeDigest, now, now + lifetime).run();
    let sent = false;
    if (!collision) {
      try { sent = await delivery(env, { email, code, id }); } catch { sent = false; }
    }
    if (sent) await env.DB.prepare(`UPDATE subscriber_email_registration_challenge SET sent_at = ?2 WHERE id = ?1 AND expires_at > ?2`)
      .bind(id, now).run();
    return json(200, { state: "code_sent", id, email, role, expiresAt: now + lifetime, deliveryReady: sent }, googleRegistrationCookie(token, cookieLifetime));
  }

  if (Object.keys(input).length !== 2 || typeof input.id !== "string" || typeof input.code !== "string" || !/^\d{6}$/.test(input.code)) {
    return json(400, { error: "invalid_code" });
  }
  if (!digest) return json(401, { error: "code_invalid_or_expired" });
  const row = await env.DB.prepare(`SELECT id, email, role FROM subscriber_email_registration_challenge
    WHERE browser_digest = ?1 AND id = ?2 AND sent_at IS NOT NULL AND consumed_at IS NULL
      AND expires_at > ?3 AND attempts < 5`).bind(digest, input.id, now).first();
  if (!row) return json(422, { error: "code_invalid_or_expired" });
  const codeDigest = await sign(secret, ["direct-email-code", row.id, row.email, row.role, input.code]);
  const confirmed = await env.DB.prepare(`UPDATE subscriber_email_registration_challenge
    SET attempts = attempts + 1, consumed_at = CASE WHEN code_digest = ?4 THEN ?3 END
    WHERE browser_digest = ?1 AND id = ?2 AND expires_at > ?3 AND sent_at IS NOT NULL
      AND consumed_at IS NULL AND attempts < 5 RETURNING consumed_at`)
    .bind(digest, row.id, now, codeDigest).first();
  if (!confirmed?.consumed_at) return json(422, { error: "code_invalid_or_expired" });
  const subject = "email:" + await sign(secret, ["direct-email-subject", row.email]);
  const flow = await env.DB.prepare(`UPDATE subscriber_google_flow SET verified_subject = ?2, verified_email = ?3,
    expires_at = ?4 WHERE browser_digest = ?1 AND auth_method = 'email' AND expires_at > ?5
      AND coalesce(draft_role, registration_role) = ?6 RETURNING browser_digest`)
    .bind(digest, subject, row.email, now + cookieLifetime, now, row.role).first();
  if (!flow) return json(409, { error: "registration_flow_expired" });
  return json(200, { state: "verified", email: row.email, role: row.role, expiresIn: cookieLifetime, authMethod: "email" });
}
