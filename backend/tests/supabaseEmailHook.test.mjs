import assert from "node:assert/strict";
import test from "node:test";
import { handleSupabaseEmailHook } from "../supabaseEmailHook.mjs";

const origin = "https://safaqat-testing.pages.dev";
const secretBytes = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const secret = `v1,whsec_${Buffer.from(secretBytes).toString("base64")}`;

async function request(payload, { timestamp = 1_800_000_000, signatureSecret = secret } = {}) {
  const body = JSON.stringify(payload);
  const id = "wh_test_event_01";
  const keyBytes = Uint8Array.from(Buffer.from(signatureSecret.slice(9), "base64"));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`))).toString("base64");
  return new Request(`${origin}/api/auth/supabase/email-hook`, {
    method: "POST", headers: {
      "Content-Type": "application/json", "webhook-id": id, "webhook-timestamp": String(timestamp),
      "webhook-signature": `v1,${signature}`,
    }, body,
  });
}

function payload(action = "signup") {
  return {
    user: { email: "visitor@example.test", id: "8de4fb77-0ff3-47b6-994c-f052ce89c901" },
    email_data: { email_action_type: action, token_hash: "a".repeat(64), site_url: origin },
  };
}

test("Supabase email hook verifies signature and sends a non-consuming token-hash link", async () => {
  let sent;
  const response = await handleSupabaseEmailHook(await request(payload()), {
    APP_ORIGIN: origin, SUPABASE_EMAIL_HOOK_SECRET: secret,
  }, { clock: () => 1_800_000_000, mailer: async (_env, message) => { sent = message; return true; } });
  assert.equal(response.status, 200);
  assert.equal(sent.email, "visitor@example.test");
  assert.match(sent.subject, /Confirm your email/);
  assert.match(sent.html, /\/auth\/confirm\?token_hash=a{64}&amp;type=signup/);
  assert.equal(sent.html.includes("auth/v1/verify?token="), false);
});

test("Supabase email hook creates recovery links for the reset route", async () => {
  let sent;
  const response = await handleSupabaseEmailHook(await request(payload("recovery")), {
    APP_ORIGIN: origin, SUPABASE_EMAIL_HOOK_SECRET: secret,
  }, { clock: () => 1_800_000_000, mailer: async (_env, message) => { sent = message; return true; } });
  assert.equal(response.status, 200);
  assert.match(sent.html, /\/auth\/reset\?token_hash=a{64}&amp;type=recovery/);
  assert.match(sent.subject, /Reset your password/);
});

test("Supabase email hook rejects bad, stale, and unsupported requests without sending", async () => {
  const env = { APP_ORIGIN: origin, SUPABASE_EMAIL_HOOK_SECRET: secret };
  let sends = 0;
  const mailer = async () => { sends += 1; return true; };
  const bad = await handleSupabaseEmailHook(await request(payload(), { signatureSecret: `v1,whsec_${Buffer.from(new Uint8Array(32).fill(9)).toString("base64")}` }), env, { clock: () => 1_800_000_000, mailer });
  assert.equal(bad.status, 401);
  const stale = await handleSupabaseEmailHook(await request(payload(), { timestamp: 1_799_999_000 }), env, { clock: () => 1_800_000_000, mailer });
  assert.equal(stale.status, 401);
  const unsupported = await handleSupabaseEmailHook(await request(payload("invite")), env, { clock: () => 1_800_000_000, mailer });
  assert.equal(unsupported.status, 400);
  assert.equal(sends, 0);
});
