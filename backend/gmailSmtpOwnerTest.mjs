import { findActiveSession } from "./sessions.mjs";
import { readSessionCookie } from "./sessionCookie.mjs";
import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { phoneEmailDeliveryConfigured, sendRegistrationEmailVerification } from "./providers/phoneAuthorizationEmail.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";

const ownerEmail = "safaqat.eg2026@gmail.com";
const encoder = new TextEncoder();

function json(status, body) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

async function sign(secret, fields) {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(secret.match(/../g), pair => parseInt(pair, 16)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(fields)))),
    value => value.toString(16).padStart(2, "0")).join("");
}

export async function handleGmailSmtpOwnerTest(request, env, {
  clock = () => Math.floor(Date.now() / 1000), delivery = sendRegistrationEmailVerification,
} = {}) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || url.origin !== env.APP_ORIGIN) return json(403, { error: "origin_denied" });
  if (env.SMTP_OWNER_TEST_ENABLED !== "true" || !env.DB || !phoneEmailDeliveryConfigured(env)) {
    return json(503, { error: "smtp_test_unavailable" });
  }
  if (request.method !== "POST" || url.pathname !== "/api/operations/gmail-smtp-test" || url.search ||
      request.headers.get("Origin") !== env.APP_ORIGIN ||
      request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return json(403, { error: "owner_test_denied" });
  }
  try {
    const bytes = await readBoundedBody(request, 32);
    if (!bytes || JSON.stringify(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))) !== "{}") {
      return json(400, { error: "invalid_request" });
    }
  } catch { return json(400, { error: "invalid_request" }); }
  const actor = await findActiveSession(env.DB, readSessionCookie(request.headers.get("Cookie")), clock());
  if (!actor) return json(401, { error: "owner_session_required" });
  const owner = await env.DB.prepare("SELECT lower(email) AS email FROM subscriber WHERE id = ?1 AND state = 'active'")
    .bind(actor.subscriberId).first();
  if (owner?.email !== ownerEmail) return json(403, { error: "owner_test_denied" });

  const subjectDigest = await sign(env.PHONE_EMAIL_CODE_HMAC_SECRET, ["gmail-smtp-owner-test", ownerEmail]);
  if (!await reserveAuthAttempt(env.DB, { action: "account_recovery", subjectDigest,
    now: clock(), windowSeconds: 315360000, limit: 1 })) return json(409, { error: "smtp_test_already_attempted" });
  const bytes = new Uint32Array(1);
  do crypto.getRandomValues(bytes); while (bytes[0] >= 4294000000);
  const code = String(bytes[0] % 1000000).padStart(6, "0");
  let sent = false;
  try { sent = await delivery(env, { email: ownerEmail, code, id: crypto.randomUUID() }); } catch { sent = false; }
  return sent ? json(200, { delivered: true, recipient: ownerEmail }) : json(502, { error: "smtp_delivery_failed" });
}
