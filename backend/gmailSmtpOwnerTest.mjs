import { findActiveOwnerSession, readOwnerSessionCookie, OWNER_EMAIL } from "./ownerAuthentication.mjs";
import { phoneEmailDeliveryConfigured, sendRegistrationEmailVerification } from "./providers/phoneAuthorizationEmail.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";

function json(status, body) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function handleGmailSmtpOwnerTest(request, env, {
  clock = () => Math.floor(Date.now() / 1000), delivery = sendRegistrationEmailVerification,
} = {}) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || url.origin !== env.APP_ORIGIN) return json(403, { error: "origin_denied" });
  if (!env.DB || !phoneEmailDeliveryConfigured(env)) return json(503, { error: "smtp_test_unavailable" });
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
  const now = clock();
  const token = readOwnerSessionCookie(request.headers.get("Cookie"));
  const actor = await findActiveOwnerSession(env.DB, token, now);
  if (!actor || actor.email.toLowerCase() !== OWNER_EMAIL) return json(401, { error: "owner_mfa_session_required" });
  if (actor.mfaRotationRequired) return json(403, { error: "owner_mfa_rotation_required" });

  // Claim the one-time test before delivery; failures cannot be replayed as more test mail.
  await env.DB.prepare(`UPDATE administrator_owner SET smtp_test_enabled = 0, smtp_test_expires_at = NULL
    WHERE administrator_id = '000000' AND smtp_test_enabled = 1 AND smtp_test_expires_at <= ?1`).bind(now).run();
  const claim = await env.DB.prepare(`UPDATE administrator_owner SET smtp_test_enabled = 0, smtp_test_expires_at = NULL
    WHERE administrator_id = '000000' AND email = ?1 AND membership_number = '000000' AND smtp_test_enabled = 1
      AND smtp_test_expires_at > ?3
      AND EXISTS (SELECT 1 FROM administrator_owner_session WHERE token_digest = ?2 AND administrator_id = '000000'
        AND expires_at > ?3 AND revoked_at IS NULL AND mfa_verified_at IS NOT NULL)
    RETURNING administrator_id`).bind(OWNER_EMAIL, actor.tokenDigest ?? "", now).first();
  if (!claim) return json(409, { error: "smtp_test_unavailable_or_used" });

  const bytes = new Uint32Array(1);
  do crypto.getRandomValues(bytes); while (bytes[0] >= 4294000000);
  const code = String(bytes[0] % 1000000).padStart(6, "0");
  const id = crypto.randomUUID();
  let delivered = false;
  try { delivered = await delivery(env, { email: OWNER_EMAIL, code, id }); } catch { delivered = false; }
  await env.DB.prepare(`INSERT INTO administrator_owner_audit_event(id, administrator_id, action, result, occurred_at)
    VALUES (?1, '000000', 'smtp_test', ?2, ?3)`).bind(crypto.randomUUID(), delivered ? "success" : "failure", now).run();
  return delivered ? json(200, { delivered: true, recipient: OWNER_EMAIL, expiresIn: 120 })
    : json(502, { error: "smtp_delivery_failed", testDisabled: true });
}
