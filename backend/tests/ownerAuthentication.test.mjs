import assert from "node:assert/strict";
import test from "node:test";
import { handleGmailSmtpOwnerTest } from "../gmailSmtpOwnerTest.mjs";
import { calculateTotp, handleOwnerAuthentication, OWNER_EMAIL } from "../ownerAuthentication.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

const origin = "https://safaqat-testing.pages.dev";
const startNow = 2082758400;
const baseEnv = {
  APP_ORIGIN: origin,
  AUTH_HMAC_SECRET: "12".repeat(32),
  PHONE_EMAIL_CODE_HMAC_SECRET: "34".repeat(32),
  GMAIL_APP_PASSWORD: "test-only-not-a-real-password",
};

function request(path, body, cookie = "") {
  return new Request(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: origin, ...(body !== undefined && { "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

function cookie(response) {
  const value = response.headers.get("Set-Cookie");
  assert.ok(value);
  return value.split(";", 1)[0];
}

async function provision(t) {
  const { database, sql } = databaseForTest(t);
  const sent = [];
  let now = startNow;
  const env = { ...baseEnv, DB: database };
  const bootstrapDelivery = async (_env, email) => { sent.push(email); return true; };
  const call = (path, body, ownerCookie = "") => handleOwnerAuthentication(request(path, body, ownerCookie), env, {
    clock: () => now, bootstrapDelivery, emailDelivery: async (_env, email) => { sent.push(email); return true; },
  });
  const started = await call("/api/owner/bootstrap/start", { email: OWNER_EMAIL, membershipNumber: "000000" });
  assert.equal(started.status, 200);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner").get().count, 0);
  const token = sent[0].text.match(/#([a-f0-9]{64})/)[1];
  const saved = sql.prepare("SELECT token_digest, expires_at FROM administrator_owner_bootstrap WHERE id='000000'").get();
  assert.equal(saved.token_digest.length, 64);
  assert.notEqual(saved.token_digest, token);
  assert.equal(saved.expires_at, startNow + 600);
  const preparedResponse = await call("/api/owner/bootstrap/prepare", { token });
  assert.equal(preparedResponse.status, 200);
  const setup = await preparedResponse.json();
  const pending = sql.prepare("SELECT mfa_secret_ciphertext FROM administrator_owner_bootstrap WHERE id='000000'").get();
  assert.ok(pending.mfa_secret_ciphertext);
  assert.equal(pending.mfa_secret_ciphertext.includes(setup.secret), false);
  assert.equal((await call("/api/owner/bootstrap/prepare", { token })).status, 410);
  return { call, env, sql, sent, setup, token, setNow(value) { now = value; } };
}

test("owner bootstrap requires verified mailbox link and confirmed TOTP before creating account", async t => {
  const flow = await provision(t);
  const code = await calculateTotp(flow.setup.secret, Math.floor(startNow / 30));
  const wrongCode = String((Number(code) + 1) % 1000000).padStart(6, "0");
  assert.equal((await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code: wrongCode })).status, 401);
  assert.equal(flow.sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner").get().count, 0);
  const response = await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual({ email: body.email, membership: body.membershipNumber, smtp: body.smtpTestAvailable },
    { email: OWNER_EMAIL, membership: "000000", smtp: true });
  const owner = flow.sql.prepare("SELECT administrator_id, membership_number, email, email_verified_at, mfa_last_step, smtp_test_enabled FROM administrator_owner").get();
  assert.deepEqual({ id: owner.administrator_id, membership: owner.membership_number, email: owner.email, verified: owner.email_verified_at, smtp: owner.smtp_test_enabled },
    { id: "000000", membership: "000000", email: OWNER_EMAIL, verified: startNow, smtp: 1 });
  assert.equal(flow.sql.prepare("SELECT COUNT(*) AS count FROM subscriber").get().count, 0);
  assert.equal(flow.sql.prepare("SELECT COUNT(*) AS count FROM administrator_permission WHERE administrator_id='000000'").get().count, 5);
  assert.equal(flow.sql.prepare("SELECT token_digest, consumed_at, mfa_secret_ciphertext FROM administrator_owner_bootstrap").get().token_digest, null);
  assert.equal(flow.sql.prepare("SELECT token_digest, mfa_verified_at FROM administrator_owner_session").get().mfa_verified_at, startNow);
  assert.deepEqual(flow.sql.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(flow.sql.prepare("SELECT rotation_required FROM administrator_owner_mfa_state WHERE administrator_id='000000'").get().rotation_required, 1);
  assert.equal((await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code })).status, 410);
});

test("owner dashboard requires MFA session and sensitive access stays gated until the new MFA key is confirmed", async t => {
  const flow = await provision(t);
  const initialCode = await calculateTotp(flow.setup.secret, Math.floor(startNow / 30));
  const ownerResponse = await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code: initialCode });
  const oldCookie = cookie(ownerResponse);
  assert.equal((await flow.call("/api/owner/dashboard")).status, 401);

  const before = await flow.call("/api/owner/dashboard", undefined, oldCookie);
  assert.equal(before.status, 200);
  const beforeBody = await before.json();
  assert.equal(beforeBody.owner.membershipNumber, "000000");
  assert.equal(beforeBody.security.mfaRotationRequired, true);
  assert.deepEqual(beforeBody.system, { api: "reachable", database: "reachable" });
  assert.deepEqual(beforeBody.sections, { subscribers: false, permissions: false, statistics: false,
    security: false, settings: false, catalog: false, storage: false });
  assert.equal("subscribers" in beforeBody, false);

  flow.setNow(startNow + 30);
  const currentCode = await calculateTotp(flow.setup.secret, Math.floor((startNow + 30) / 30));
  const started = await flow.call("/api/owner/mfa-rotation/start", { currentMfaCode: currentCode }, oldCookie);
  assert.equal(started.status, 200);
  const pending = await started.json();
  assert.equal(pending.pending, true);
  assert.notEqual(pending.secret, flow.setup.secret);
  assert.ok(pending.expiresAt > startNow + 30);
  const pendingCiphertext = flow.sql.prepare("SELECT pending_secret_ciphertext FROM administrator_owner_mfa_state WHERE administrator_id='000000'").get().pending_secret_ciphertext;
  assert.equal((await flow.call("/api/owner/mfa-rotation/start", { currentMfaCode: currentCode }, oldCookie)).status, 401);
  const stateBeforeConfirm = flow.sql.prepare(`SELECT pending_secret_ciphertext, rotation_required
    FROM administrator_owner_mfa_state WHERE administrator_id='000000'`).get();
  assert.equal(stateBeforeConfirm.rotation_required, 1);
  assert.equal(stateBeforeConfirm.pending_secret_ciphertext.includes(pending.secret), false);
  assert.equal(stateBeforeConfirm.pending_secret_ciphertext, pendingCiphertext);

  const newCode = await calculateTotp(pending.secret, Math.floor((startNow + 30) / 30));
  const wrongCode = String((Number(newCode) + 1) % 1_000_000).padStart(6, "0");
  assert.equal((await flow.call("/api/owner/mfa-rotation/confirm", { newMfaCode: wrongCode }, oldCookie)).status, 401);
  assert.equal(flow.sql.prepare("SELECT rotation_required FROM administrator_owner_mfa_state WHERE administrator_id='000000'").get().rotation_required, 1);

  const confirmed = await flow.call("/api/owner/mfa-rotation/confirm", { newMfaCode: newCode }, oldCookie);
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).rotated, true);
  const newCookie = cookie(confirmed);
  assert.equal((await flow.call("/api/owner/dashboard", undefined, oldCookie)).status, 401);
  const after = await flow.call("/api/owner/dashboard", undefined, newCookie);
  assert.equal(after.status, 200);
  const afterBody = await after.json();
  assert.equal(afterBody.security.mfaRotationRequired, false);
  assert.deepEqual(afterBody.sections, { subscribers: true, permissions: true, statistics: true,
    security: true, settings: true, catalog: true, storage: true });
  assert.deepEqual(afterBody.features, { testFixtures: false });
  assert.equal(flow.sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_security_audit").get().count, 2);
  assert.deepEqual(flow.sql.prepare("PRAGMA foreign_key_check").all(), []);
});

test("owner bootstrap defaults to the SMTP provider instead of its message builder", async t => {
  const { database, sql } = databaseForTest(t);
  const env = { ...baseEnv, DB: database, GMAIL_APP_PASSWORD: "short" };
  const entries = [];
  const originalError = console.error;
  console.error = (...args) => entries.push(args);
  let response;
  try {
    response = await handleOwnerAuthentication(
      request("/api/owner/bootstrap/start", { email: OWNER_EMAIL, membershipNumber: "000000" }),
      env,
      { clock: () => startNow },
    );
  } finally { console.error = originalError; }
  assert.equal(response.status, 502);
  assert.deepEqual(entries, [["safaqat_gmail_smtp_failure", {
    stage: "preflight", reason: "smtp_configuration_invalid",
  }]]);
  assert.equal(sql.prepare("SELECT token_digest, consumed_at FROM administrator_owner_bootstrap WHERE id='000000'").get().token_digest, null);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner").get().count, 0);
});

test("owner bootstrap link expires after ten minutes and wrong membership number sends no email", async t => {
  const { database, sql } = databaseForTest(t);
  const sent = [];
  const env = { ...baseEnv, DB: database };
  let now = startNow;
  const call = (body) => handleOwnerAuthentication(request("/api/owner/bootstrap/start", body), env, {
    clock: () => now, bootstrapDelivery: async (_env, message) => { sent.push(message); return true; },
  });
  await call({ email: OWNER_EMAIL, membershipNumber: "000001" });
  assert.equal(sent.length, 0);
  await call({ email: OWNER_EMAIL, membershipNumber: "000000" });
  const token = sent[0].text.match(/#([a-f0-9]{64})/)[1];
  now += 601;
  const result = await handleOwnerAuthentication(request("/api/owner/bootstrap/prepare", { token }), env, { clock: () => now });
  assert.equal(result.status, 410);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner").get().count, 0);
});

test("owner bootstrap tracks SMTP outcomes, enforces 60-second cooldown, and caps delivery at five hourly requests", async t => {
  const { database, sql } = databaseForTest(t);
  let now = startNow;
  const sent = [];
  const env = { ...baseEnv, DB: database };
  let shouldSend = false;
  const call = () => handleOwnerAuthentication(request("/api/owner/bootstrap/start", {
    email: OWNER_EMAIL, membershipNumber: "000000",
  }), env, {
    clock: () => now,
    bootstrapDelivery: async (_env, message) => { sent.push(message); return shouldSend; },
  });

  const failed = await call();
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), {
    error: "owner_setup_delivery_failed", deliveryStatus: "failed", retryAfterSeconds: 60,
  });
  assert.deepEqual(sql.prepare("SELECT outcome, failure_stage FROM administrator_owner_bootstrap_delivery_attempt").all().map(row => ({
    outcome: row.outcome, failure_stage: row.failure_stage,
  })), [
    { outcome: "failed", failure_stage: "smtp_delivery" },
  ]);

  now += 30;
  const cooldown = await call();
  assert.equal(cooldown.status, 429);
  assert.equal((await cooldown.json()).retryAfterSeconds, 30);
  assert.equal(sent.length, 1);

  shouldSend = true;
  for (let requestNumber = 1; requestNumber < 5; requestNumber += 1) {
    now += 30;
    const response = await call();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).deliveryStatus, "smtp_accepted");
    now += 60;
  }
  const limited = await call();
  assert.equal(limited.status, 429);
  const limitedBody = await limited.json();
  assert.equal(limitedBody.deliveryStatus, "rate_limited");
  assert.equal(limitedBody.retryAfterSeconds, 3600 - (now % 3600));
  assert.equal(sent.length, 5);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_bootstrap_delivery_attempt WHERE outcome='smtp_accepted'").get().count, 4);
  assert.equal(sql.prepare("SELECT attempts FROM subscriber_auth_rate_limit WHERE action='challenge_issue'").get().attempts, 5);
});

test("owner sign-in requires 120-second email OTP plus non-replayed TOTP", async t => {
  const flow = await provision(t);
  const setupCode = await calculateTotp(flow.setup.secret, Math.floor(startNow / 30));
  const provisioned = await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code: setupCode });
  assert.equal(provisioned.status, 200);
  flow.setNow(startNow + 30);
  const start = await flow.call("/api/owner/auth/start", { email: OWNER_EMAIL });
  assert.equal(start.status, 200);
  const challengeId = (await start.json()).challengeId;
  const emailCode = flow.sent.at(-1).code;
  const mfaCode = await calculateTotp(flow.setup.secret, Math.floor((startNow + 30) / 30));
  const login = await flow.call("/api/owner/auth/verify", { challengeId, emailCode, mfaCode });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).smtpTestAvailable, true);
  assert.equal((await flow.call("/api/owner/auth/verify", { challengeId, emailCode, mfaCode })).status, 410);
  const nextStart = await flow.call("/api/owner/auth/start", { email: OWNER_EMAIL });
  const nextId = (await nextStart.json()).challengeId;
  const nextEmailCode = flow.sent.at(-1).code;
  assert.equal((await flow.call("/api/owner/auth/verify", { challengeId: nextId, emailCode: nextEmailCode, mfaCode })).status, 401);
});

test("restricted SMTP test requires MFA session and atomically disables after one attempt", async t => {
  const flow = await provision(t);
  const code = await calculateTotp(flow.setup.secret, Math.floor(startNow / 30));
  const ownerResponse = await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code });
  const ownerCookie = cookie(ownerResponse);
  flow.sql.prepare(`UPDATE administrator_owner_mfa_state SET rotation_required=0, rotated_at=?
    WHERE administrator_id='000000'`).run(startNow);
  const sent = [];
  const testRequest = owner => new Request(origin + "/api/operations/gmail-smtp-test", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...(owner && { Cookie: owner }) }, body: "{}",
  });
  const handler = (owner, delivery) => handleGmailSmtpOwnerTest(testRequest(owner), flow.env, {
    clock: () => startNow, delivery: async (_env, message) => { sent.push(message); return delivery; },
  });
  assert.equal((await handler("")).status, 401);
  const success = await handler(ownerCookie, true);
  assert.equal(success.status, 200);
  assert.equal((await success.json()).recipient, OWNER_EMAIL);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].code.length, 6);
  assert.equal(flow.sql.prepare("SELECT smtp_test_enabled FROM administrator_owner").get().smtp_test_enabled, 0);
  assert.equal((await handler(ownerCookie, true)).status, 409);
  assert.equal(sent.length, 1);
});

test("restricted SMTP test stays disabled after an unsuccessful delivery", async t => {
  const flow = await provision(t);
  const code = await calculateTotp(flow.setup.secret, Math.floor(startNow / 30));
  const ownerResponse = await flow.call("/api/owner/bootstrap/complete", { token: flow.token, code });
  const ownerCookie = cookie(ownerResponse);
  flow.sql.prepare(`UPDATE administrator_owner_mfa_state SET rotation_required=0, rotated_at=?
    WHERE administrator_id='000000'`).run(startNow);
  const sent = [];
  const request = new Request(origin + "/api/operations/gmail-smtp-test", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", Cookie: ownerCookie }, body: "{}",
  });
  const response = await handleGmailSmtpOwnerTest(request, flow.env, {
    clock: () => startNow, delivery: async (_env, message) => { sent.push(message); return false; },
  });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).testDisabled, true);
  assert.equal(sent.length, 1);
  const flag = flow.sql.prepare("SELECT smtp_test_enabled, smtp_test_expires_at FROM administrator_owner").get();
  assert.equal(flag.smtp_test_enabled, 0);
  assert.equal(flag.smtp_test_expires_at, null);
});
