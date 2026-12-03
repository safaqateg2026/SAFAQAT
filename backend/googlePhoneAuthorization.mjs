import { approvedVersions, googleRegistrationSubmission } from "./googleRegistrationSubmission.mjs";
import { registrationDraft } from "./registrationDraft.mjs";
import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { isAdultRegistrationNonce, readGoogleRegistrationCookie } from "./googleRegistration.mjs";
import { digestSessionToken, findActiveSession } from "./sessions.mjs";
import { readSessionCookie } from "./sessionCookie.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { phoneEmailDeliveryConfigured, sendPhoneAuthorizationEmail } from "./providers/phoneAuthorizationEmail.mjs";

const prefix = "/api/auth/google/phone/";
const encoder = new TextEncoder();
const egyptianMobile = /^\+201[0125][0-9]{8}$/;
const maxAttempts = 5;
const resendSeconds = 60;
const codeLifetimeSeconds = 120;
const expiresAfterResend = codeLifetimeSeconds - resendSeconds;
const daySeconds = 86400;
const dailyRecipientLimit = 10;
const dailyProjectLimit = 100;

function json(status, body, sessionCookie = null) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (sessionCookie) headers["Set-Cookie"] = sessionCookie;
  return Response.json(body, {
    status,
    headers,
  });
}

async function proofForRequest(request, database, now) {
  const token = readGoogleRegistrationCookie(request);
  if (!token) return null;
  const digest = await digestSessionToken(token);
  const proof = await database.prepare(`
    SELECT flow.verified_subject, flow.verified_email, flow.expires_at, flow.auth_method, flow.nonce,
      coalesce(pending.phone, flow.email_authorized_phone) AS email_authorized_phone,
      coalesce(flow.draft_role, flow.registration_role) AS registration_role,
      coalesce(identity.subscriber_id, email_identity.subscriber_id) AS subscriber_id, contact.phone AS contact_phone
    FROM subscriber_google_flow AS flow
    LEFT JOIN subscriber_pending_email_phone AS pending
      ON pending.subject = flow.verified_subject AND pending.email = lower(flow.verified_email)
    LEFT JOIN subscriber_google_identity AS identity ON identity.subject = flow.verified_subject
    LEFT JOIN subscriber_email_identity AS email_identity ON email_identity.subject = flow.verified_subject
    LEFT JOIN subscriber_email_authorized_phone AS contact ON contact.subscriber_id = coalesce(identity.subscriber_id, email_identity.subscriber_id)
    WHERE flow.browser_digest = ?1 AND flow.expires_at > ?2
      AND flow.verified_subject IS NOT NULL AND flow.verified_email IS NOT NULL
  `).bind(digest, now).first();
  if (!proof) return null;
  let sessionDigest = null;
  if (proof.subscriber_id) {
    const session = readSessionCookie(request.headers.get("Cookie"));
    const actor = await findActiveSession(database, session, now);
    if (actor?.subscriberId !== proof.subscriber_id) return null;
    sessionDigest = await digestSessionToken(session);
  }
  return { ...proof, digest, sessionDigest };
}

async function sign(key, fields) {
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(fields))));
  return Array.from(signature, byte => byte.toString(16).padStart(2, "0")).join("");
}

function randomCode() {
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0] >= 4294000000);
  return String(buffer[0] % 1000000).padStart(6, "0");
}

async function readBody(request, limit = 1024) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return null;
  try {
    const bytes = await readBoundedBody(request, limit);
    return bytes ? JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) : null;
  } catch {
    return null;
  }
}

async function progress(db, proof, now, deliveryReady) {
  const challenge = await db.prepare(`
    SELECT id, phone, attempts, resend_at, min(expires_at, resend_at + ?3) AS expires_at, sent_at
    FROM subscriber_email_phone_challenge
    WHERE flow_digest = ?1 AND challenge_role IS ?4 AND min(expires_at, resend_at + ?3) > ?2 AND consumed_at IS NULL
  `).bind(proof.digest, now, expiresAfterResend, proof.registration_role).first();
  return {
    deliveryReady,
    authorizedPhone: proof.subscriber_id ? proof.contact_phone : proof.email_authorized_phone,
    challenge: challenge && {
      id: challenge.id, phone: challenge.phone, sent: challenge.sent_at !== null,
      expiresIn: challenge.expires_at - now,
      resendIn: Math.max(0, challenge.resend_at - now),
      attemptsRemaining: maxAttempts - challenge.attempts,
    },
  };
}

async function start(db, env, proof, key, subject, phone, now, socketConnector, clock, sendEmail) {
  const existing = await db.prepare(`
    SELECT resend_at FROM subscriber_email_phone_challenge WHERE subject_digest = ?1 AND resend_at > ?2
  `).bind(subject, now).first();
  if (existing) return json(429, { error: "resend_cooldown", retryAfter: existing.resend_at - now });
  const limitSubject = await sign(key, ["phone-email-issue", proof.verified_email.toLowerCase()]);
  if (!await reserveAuthAttempt(db, {
    action: "challenge_issue", subjectDigest: limitSubject, now, windowSeconds: 3600, limit: 5,
  })) return json(429, { error: "email_rate_limited" });

  const recipientDay = await sign(key, ["phone-email-recipient-day", proof.verified_email.toLowerCase()]);
  const projectDay = await sign(key, ["phone-email-project-day"]);
  for (const [subjectDigest, limit] of [[recipientDay, dailyRecipientLimit], [projectDay, dailyProjectLimit]]) {
    if (!await reserveAuthAttempt(db, {
      action: "challenge_issue", subjectDigest, now, windowSeconds: daySeconds, limit,
    })) return json(429, { error: "email_daily_limit", retryAfter: daySeconds - (now % daySeconds) });
  }

  const id = crypto.randomUUID();
  const code = randomCode();
  const linkToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const linkDigest = await sign(key, ["phone-email-link", linkToken]);
  const digest = await sign(key, ["phone-email-code", id, phone, code]);
  await db.batch([db.prepare("DELETE FROM subscriber_email_phone_challenge WHERE expires_at <= ?1 AND resend_at <= ?1")
    .bind(now)]);
  const row = await db.prepare(`
    INSERT INTO subscriber_email_phone_challenge
      (subject_digest, id, flow_digest, subscriber_id, phone, code_digest, resend_at, expires_at, link_digest, challenge_role)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?10, ?11 WHERE EXISTS (
      SELECT 1 FROM subscriber_google_flow WHERE browser_digest = ?3 AND expires_at > ?9 AND coalesce(draft_role, registration_role) IS ?11
    )
    ON CONFLICT (subject_digest) DO UPDATE SET id = excluded.id, flow_digest = excluded.flow_digest,
      subscriber_id = excluded.subscriber_id, phone = excluded.phone, code_digest = excluded.code_digest,
      resend_at = excluded.resend_at, expires_at = excluded.expires_at,
      link_digest = excluded.link_digest, challenge_role = excluded.challenge_role, attempts = 0, sent_at = NULL, consumed_at = NULL
    WHERE subscriber_email_phone_challenge.resend_at <= ?9
    RETURNING id
  `).bind(subject, id, proof.digest, proof.subscriber_id, phone, digest, now + resendSeconds,
    Math.min(now + codeLifetimeSeconds, proof.expires_at), now, linkDigest, proof.registration_role).first();
  if (!row) return json(429, { error: "resend_cooldown", retryAfter: resendSeconds });

  try {
    if (await sendEmail(env, { email: proof.verified_email, phone, code, id, linkToken }, { socketConnector })) {
      const sent = await db.prepare(`
        UPDATE subscriber_email_phone_challenge SET sent_at = ?2
        WHERE id = ?1 AND expires_at > ?2 RETURNING id
      `).bind(id, clock()).first();
      if (sent) return json(200, await progress(db, proof, clock(), true));
    }
  } catch { /* Provider details and confirmation code never reach logs or the response. */ }
  return json(503, { error: "email_delivery_failed" });
}

async function confirm(db, proof, key, subject, input, now) {
  const link = input.token ? await sign(key, ["phone-email-link", input.token]) : null;
  const challenge = await db.prepare(`
    SELECT id, phone FROM subscriber_email_phone_challenge
    WHERE subject_digest = ?1 AND flow_digest = ?3 AND challenge_role IS ?5 AND (id = ?2 OR link_digest = ?4)
  `).bind(subject, input.id ?? null, proof.digest, link, proof.registration_role).first();
  if (!challenge) return json(422, { error: "code_invalid_or_expired" });
  const digest = link ?? await sign(key, ["phone-email-code", challenge.id, challenge.phone, input.code]);
  const updated = await db.prepare(`
    UPDATE subscriber_email_phone_challenge SET attempts = attempts + 1,
      consumed_at = CASE WHEN (CASE WHEN ?9 THEN link_digest ELSE code_digest END) = ?5 THEN ?4 END
    WHERE subject_digest = ?1 AND id = ?2 AND flow_digest = ?3 AND min(expires_at, resend_at + ?8) > ?4
      AND sent_at IS NOT NULL AND consumed_at IS NULL AND attempts < 5
      AND EXISTS (SELECT 1 FROM subscriber_google_flow WHERE browser_digest = ?3 AND expires_at > ?4
        AND coalesce(draft_role, registration_role) IS ?10 AND auth_method = ?11)
      AND ((subscriber_id IS NULL AND (
        (?11 = 'google' AND NOT EXISTS (
        SELECT 1 FROM subscriber_google_identity WHERE subject = ?7
        )) OR (?11 = 'email' AND NOT EXISTS (
          SELECT 1 FROM subscriber_email_identity WHERE subject = ?7
        ))
      )) OR EXISTS (
        SELECT 1 FROM subscriber_session AS session
        JOIN subscriber ON subscriber.id = session.subscriber_id AND subscriber.state = 'active'
        LEFT JOIN subscriber_google_identity AS identity ON identity.subscriber_id = subscriber.id AND identity.subject = ?7
        LEFT JOIN subscriber_email_identity AS email_identity ON email_identity.subscriber_id = subscriber.id AND email_identity.subject = ?7
        WHERE session.subscriber_id = subscriber_email_phone_challenge.subscriber_id
          AND (identity.subject IS NOT NULL OR email_identity.subject IS NOT NULL)
          AND session.token_digest = ?6 AND session.revoked_at IS NULL
          AND session.expires_at > ?4 AND session.issued_at <= ?4
      ))
    RETURNING attempts, consumed_at
  `).bind(subject, challenge.id, proof.digest, now, digest, proof.sessionDigest, proof.verified_subject,
    expiresAfterResend, link ? 1 : 0, proof.registration_role, proof.auth_method).first();
  if (updated?.consumed_at != null) return json(200, await progress(db, {
    ...proof, email_authorized_phone: challenge.phone, contact_phone: challenge.phone,
  }, now, true));
  return json(422, { error: "code_invalid_or_expired",
    ...(updated && { attemptsRemaining: maxAttempts - updated.attempts }) });
}

export async function handleGooglePhoneAuthorization(request, env, {
  socketConnector, sendEmail = sendPhoneAuthorizationEmail, clock = () => Math.floor(Date.now() / 1000),
} = {}) {
  const url = new URL(request.url);
  const origin = env.APP_ORIGIN;
  if (url.protocol !== "https:" || url.origin !== origin) return json(403, { error: "origin_denied" });
  const directEmailReady = env.GOOGLE_REGISTRATION_REQUIRED !== "true" && env.DIRECT_EMAIL_REGISTRATION_ENABLED === "true" &&
    env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED === "true" && Boolean(approvedVersions(env)) && phoneEmailDeliveryConfigured(env);
  if ((!directEmailReady && (env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true" || env.GOOGLE_AUTH_ENABLED !== "true")) || !env.DB) {
    return json(503, { error: "phone_authorization_disabled" });
  }
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && !approvedVersions(env)) {
    return json(503, { error: "registration_disabled" });
  }
  const completion = url.pathname === "/api/registration/complete";
  if (completion && env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED !== "true") {
    return json(503, { error: "registration_disabled" });
  }
  const action = completion ? "complete" : url.pathname.slice(prefix.length);
  if ((!completion && !["status", "start", "confirm", "confirm-link", "draft"].includes(action)) || url.search) return json(404, { error: "not_found" });
  const read = action === "status" || (["draft", "complete"].includes(action) && request.method === "GET");
  if (request.method !== (read ? "GET" : "POST")) return json(405, { error: "method_not_allowed" });
  const requestOrigin = request.headers.get("Origin");
  if ((!read && requestOrigin !== origin) || (requestOrigin && requestOrigin !== origin)) {
    return json(403, { error: "origin_denied" });
  }

  const now = clock();
  const proof = await proofForRequest(request, env.DB, now);
  if (!proof || (proof.auth_method !== "google" && !directEmailReady)) {
    return json(401, { error: "email_verification_required" });
  }
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && !proof.subscriber_id && !isAdultRegistrationNonce(proof.nonce)) {
    return json(403, { error: "adult_confirmation_required" });
  }
  if (proof.auth_method === "google" && (env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true" || env.GOOGLE_AUTH_ENABLED !== "true")) {
    return json(503, { error: "google_registration_disabled" });
  }
  if (action === "complete") {
    const result = await googleRegistrationSubmission(env, proof, request.method, read ? null : await readBody(request, 4096), now);
    return json(result.status, result.body, result.sessionCookie);
  }
  if (action === "draft") {
    const scope = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(["draft", proof.digest, proof.registration_role]))));
    const draftScope = Array.from(scope, byte => byte.toString(16).padStart(2, "0")).join("");
    const result = await registrationDraft(env.DB, { ...proof, draftScope }, request.method, read ? null : await readBody(request, 4096), now);
    if (!result) return json(404, { error: "draft_unavailable" });
    return json(result.error === "draft_conflict" ? 409 : result.error ? 400 : 200, result);
  }
  const ready = phoneEmailDeliveryConfigured(env);
  if (action === "status") return json(200, await progress(env.DB, proof, now, ready));
  if (!ready) return json(503, { error: "email_delivery_unavailable" });

  const input = await readBody(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) return json(400, { error: "invalid_request" });
  const key = await crypto.subtle.importKey("raw",
    Uint8Array.from(env.PHONE_EMAIL_CODE_HMAC_SECRET.match(/../g), byte => parseInt(byte, 16)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const subject = await sign(key, ["phone-email-subject", proof.verified_subject]);

  if (action === "start") {
    if (Object.keys(input).length !== 1 || typeof input.phone !== "string" || !egyptianMobile.test(input.phone)) {
      return json(400, { error: "invalid_phone" });
    }
    return start(env.DB, env, proof, key, subject, input.phone, now, socketConnector, clock, sendEmail);
  }
  if (action === "confirm-link") {
    if (Object.keys(input).length !== 1 || typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token)) {
      return json(400, { error: "invalid_link" });
    }
    return confirm(env.DB, proof, key, subject, { token: input.token }, now);
  }
  if (Object.keys(input).length !== 2 || typeof input.id !== "string" || !/^[a-f0-9-]{36}$/.test(input.id) ||
      typeof input.code !== "string" || !/^[0-9]{6}$/.test(input.code)) return json(400, { error: "invalid_code" });
  return confirm(env.DB, proof, key, subject, input, now);
}
