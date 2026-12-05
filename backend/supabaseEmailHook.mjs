import { sendGmailSmtpMessage } from "./providers/gmailSmtp.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const origin = "https://safaqat-testing.pages.dev";

function json(status, body = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function emailLink(action, tokenHash) {
  const type = action === "signup" ? "signup" : action === "recovery" ? "recovery" : action === "email_change" ? "email" : null;
  if (!type || typeof tokenHash !== "string" || !/^[A-Za-z0-9_-]{16,512}$/.test(tokenHash)) return null;
  const path = type === "recovery" ? "/auth/reset" : "/auth/confirm";
  const query = new URLSearchParams({ token_hash: tokenHash, type });
  return `${origin}${path}?${query}`;
}

function decodeHookSecret(value) {
  if (typeof value !== "string" || !value.startsWith("v1,whsec_")) return null;
  const encoded = value.slice(9);
  if (!/^[A-Za-z0-9+/_-]{40,128}={0,2}$/.test(encoded)) return null;
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  } catch { return null; }
}

async function verifyHookSignature(request, body, secret, now) {
  const id = request.headers.get("webhook-id") ?? "";
  const timestamp = request.headers.get("webhook-timestamp") ?? "";
  const signatures = request.headers.get("webhook-signature") ?? "";
  if (!/^[A-Za-z0-9._-]{1,256}$/.test(id) || !/^\d{1,12}$/.test(timestamp) ||
      Math.abs(now - Number(timestamp)) > 300) return false;
  const keyBytes = decodeHookSecret(secret);
  if (!keyBytes) return false;
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = encoder.encode(`${id}.${timestamp}.${decoder.decode(body)}`);
  const candidates = signatures.split(/\s+/).map(value => value.trim()).filter(value => value.startsWith("v1,"));
  for (const candidate of candidates) {
    try {
      const value = candidate.slice(3);
      if (!/^[A-Za-z0-9+/_-]{40,128}={0,2}$/.test(value)) continue;
      const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
      const bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
      if (await crypto.subtle.verify("HMAC", key, bytes, signed)) return true;
    } catch { /* try other signatures for this key version */ }
  }
  return false;
}

export async function handleSupabaseEmailHook(request, env, {
  clock = () => Math.floor(Date.now() / 1000), mailer = sendGmailSmtpMessage,
} = {}) {
  if (request.method !== "POST" || new URL(request.url).origin !== origin ||
      env.APP_ORIGIN !== origin || !env.SUPABASE_EMAIL_HOOK_SECRET) return json(404, { error: "not_found" });
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return json(415, { error: "unsupported_media_type" });
  const body = await readBoundedBody(request, 32768);
  if (!body) return json(400, { error: "invalid_payload" });
  try {
    if (!await verifyHookSignature(request, body, env.SUPABASE_EMAIL_HOOK_SECRET, clock())) return json(401, { error: "signature_invalid" });
    const payload = JSON.parse(decoder.decode(body));
    const email = payload?.user?.email;
    const action = payload?.email_data?.email_action_type;
    const link = emailLink(action, payload?.email_data?.token_hash);
    if (typeof email !== "string" || email.length > 254 ||
        !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) || !link) {
      return json(400, { error: "unsupported_email_event" });
    }
    const recovery = action === "recovery";
    const startedAt = Date.now();
    const subject = recovery ? "SAFAQAT | Reset your password" : action === "email_change" ? "SAFAQAT | Confirm your email change" : "SAFAQAT | Confirm your email address";
    const heading = recovery ? "Reset your SAFAQAT password" : action === "email_change" ? "Confirm your email change" : "Confirm your SAFAQAT account";
    const explanation = recovery
      ? "Use this one-time link to choose a new SAFAQAT password. If you did not request this, ignore this email."
      : "Use this one-time link to confirm your email address and activate your account. If you did not register, ignore this email.";
    const safeHeading = escapeHtml(heading);
    const safeExplanation = escapeHtml(explanation);
    const safeLink = escapeHtml(link);
    const text = `SAFAQAT\n\n${heading}\n${explanation}\n\n${link}\n\nThis link expires in one hour and can be used once.`;
    const html = `<!doctype html><html lang="en"><body style="margin:0;background:#21052f;color:#fff;font:16px/1.6 Arial,sans-serif"><main style="max-width:560px;margin:24px auto;padding:28px;background:#31004f;border:1px solid #ffdc63;border-radius:18px"><p style="color:#ffdc63;font-weight:bold;letter-spacing:.08em">SAFAQAT · صفقات</p><h1 style="font-size:24px">${safeHeading}</h1><p>${safeExplanation}</p><p style="margin:28px 0"><a href="${safeLink}" style="display:inline-block;padding:13px 22px;border-radius:999px;background:#ffdc63;color:#31004f;font-weight:bold;text-decoration:none">${recovery ? "Reset password" : "Confirm email"}</a></p><p style="color:#d9cde0;font-size:13px">This link expires in one hour and can be used once. Do not forward it.</p></main></body></html>`;
    const sent = await mailer(env, { email, subject, text, html, messageId: crypto.randomUUID() }, { operationTimeoutMs: 4200 });
    console.info("safaqat_auth_email_delivery", {
      action: recovery ? "recovery" : action === "email_change" ? "email_change" : "confirmation",
      outcome: sent ? "accepted_by_smtp" : "failed",
      durationMs: Math.min(60000, Math.max(0, Date.now() - startedAt)),
    });
    if (!sent) return json(503, { error: "email_delivery_failed" });
    return json(200);
  } catch {
    return json(400, { error: "invalid_payload" });
  }
}
