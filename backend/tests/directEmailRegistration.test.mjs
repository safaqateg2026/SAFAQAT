import assert from "node:assert/strict";
import test from "node:test";
import { handleDirectEmailRegistration } from "../directEmailRegistration.mjs";
import { handleGooglePhoneAuthorization } from "../googlePhoneAuthorization.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";
import { createApprovedDistricts } from "../registrationCatalogs.mjs";

const origin = "https://safaqat-testing.pages.dev";
const now = 2082758400;
const versions = { terms: "v1", privacy: "v1", commission: "v1", sales: "v1", delivery: "v1" };

async function setup(t) {
  const { database, sql } = databaseForTest(t);
  const env = {
    DB: database, APP_ORIGIN: origin, DIRECT_EMAIL_REGISTRATION_ENABLED: "true",
    GOOGLE_REGISTRATION_SUBMISSION_ENABLED: "true", GOOGLE_REGISTRATION_POLICY_VERSIONS: JSON.stringify(versions),
    GMAIL_APP_PASSWORD: "test-only-password-not-real", PHONE_EMAIL_CODE_HMAC_SECRET: "12".repeat(32),
  };
  const sent = [];
  const delivery = async (_env, message) => { sent.push(message); return true; };
  const call = (action, body, cookie = "") => handleDirectEmailRegistration(new Request(
    origin + "/api/auth/email/registration/" + action, {
      method: action === "status" ? "GET" : "POST",
      headers: { Origin: origin, ...(cookie && { Cookie: cookie }), "Content-Type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    }), env, { clock: () => now, delivery });
  return { env, sql, sent, call };
}

function cookieFrom(response) { return response.headers.get("Set-Cookie").split(";")[0]; }

test("direct email registration confirms one code, expires after 120 seconds and rejects replay", async t => {
  const { call, sent, sql } = await setup(t);
  const started = await call("start", { email: "Owner@example.test", role: "consumer" });
  assert.equal(started.status, 200);
  const body = await started.json();
  assert.equal(body.deliveryReady, true);
  assert.equal(body.expiresAt, now + 120);
  assert.equal(sent[0].email, "owner@example.test");
  assert.equal(sent[0].code.length, 6);
  assert.match(sent[0].code, /^\d{6}$/);
  const cookie = cookieFrom(started);
  const confirmed = await call("confirm", { id: body.id, code: sent[0].code }, cookie);
  assert.equal(confirmed.status, 200);
  assert.deepEqual(await confirmed.json(), {
    state: "verified", email: "owner@example.test", role: "consumer", expiresIn: 1800, authMethod: "email",
  });
  assert.equal((await call("confirm", { id: body.id, code: sent[0].code }, cookie)).status, 422);
  const flow = sql.prepare("SELECT auth_method, verified_subject, verified_email FROM subscriber_google_flow").get();
  assert.equal(flow.auth_method, "email");
  assert.match(flow.verified_subject, /^email:[a-f0-9]{64}$/);
  assert.equal(flow.verified_email, "owner@example.test");
});

test("existing subscriber emails do not receive a direct registration code", async t => {
  const { call, sent, sql } = await setup(t);
  sql.prepare(`INSERT INTO subscriber (id, role, phone, email, full_name, governorate_code, district_code, address, created_at)
    VALUES ('existing','consumer','+201012345678','linked@example.test','Existing','g','d','address',1)`).run();
  const started = await call("start", { email: "linked@example.test", role: "consumer" });
  assert.equal(started.status, 200);
  assert.equal((await started.json()).deliveryReady, false);
  assert.equal(sent.length, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_email_identity").get().count, 0);
});

test("direct email OTP verifies each of the six subscriber roles", async t => {
  const { call, sent, sql } = await setup(t);
  const roles = ["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"];
  for (const [index, role] of roles.entries()) {
    const email = `role-${index}@example.test`;
    const started = await call("start", { email, role });
    const challenge = await started.json();
    assert.equal(started.status, 200);
    assert.equal(challenge.deliveryReady, true);
    const cookie = cookieFrom(started);
    const confirmed = await call("confirm", { id: challenge.id, code: sent.at(-1).code }, cookie);
    assert.equal(confirmed.status, 200);
    const flow = sql.prepare("SELECT draft_role, verified_email, auth_method FROM subscriber_google_flow WHERE verified_email = ?")
      .get(email);
    assert.deepEqual({ role: flow.draft_role, email: flow.verified_email, method: flow.auth_method },
      { role, email, method: "email" });
  }
});

test("registration fails closed unless policy, SMTP, and direct enrollment gates are enabled", async t => {
  const { call, env, sent } = await setup(t);
  env.DIRECT_EMAIL_REGISTRATION_ENABLED = "false";
  assert.equal((await call("start", { email: "person@example.test", role: "consumer" })).status, 503);
  env.DIRECT_EMAIL_REGISTRATION_ENABLED = "true";
  delete env.GMAIL_APP_PASSWORD;
  assert.equal((await call("start", { email: "person@example.test", role: "consumer" })).status, 503);
  assert.equal(sent.length, 0);
});

test("direct email and phone OTP complete an isolated consumer account without Google identity", async t => {
  const { env, sql, sent, call: directCall } = await setup(t);
  let clock = now;
  const emailStarted = await directCall("start", { email: "new@example.test", role: "consumer" });
  const emailChallenge = await emailStarted.json();
  const cookie = cookieFrom(emailStarted);
  assert.equal((await directCall("confirm", { id: emailChallenge.id, code: sent[0].code }, cookie)).status, 200);

  const phoneCodes = [];
  const phoneCall = (action, body) => handleGooglePhoneAuthorization(new Request(
    origin + (action === "complete" ? "/api/registration/complete" : "/api/auth/google/phone/" + action), {
      method: body === undefined ? "GET" : "POST",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    }), env, {
      clock: () => clock,
      sendEmail: async (_settings, message) => { phoneCodes.push(message.code); return true; },
    });
  const phone = "+201012345678";
  const phoneChallenge = await (await phoneCall("start", { phone })).json();
  assert.equal(phoneChallenge.challenge.expiresIn, 120);
  assert.equal((await phoneCall("confirm", { id: phoneChallenge.challenge.id, code: phoneCodes[0] })).status, 200);

  const [governorateCode, districts] = createApprovedDistricts().entries().next().value;
  const [districtCode] = districts;
  const draft = await (await phoneCall("draft")).json();
  const fields = { fullName: "Direct Email Consumer", consumerBirthDate: "1990-01-01",
    governorateCode, districtCode, address: "Manual address", locationSource: "manual" };
  const save = (confirm, revision) => phoneCall("draft", { scope: draft.scope, revision, step: 4, fields, confirm });
  assert.equal((await save("basics", 0)).status, 200);
  assert.equal((await save("location", 1)).status, 200);
  const receipt = await (await phoneCall("complete")).json();
  const result = await phoneCall("complete", { accepted: true, revision: 2, policyVersions: versions });
  assert.equal(result.status, 201);
  assert.equal((await result.json()).submission.state, "active");
  assert.equal(result.headers.get("Set-Cookie").startsWith("__Host-safaqat_session="), true);
  assert.deepEqual(receipt, { policyVersions: versions });
  const identity = sql.prepare("SELECT subject, email FROM subscriber_email_identity").get();
  assert.equal(identity.email, "new@example.test");
  assert.match(identity.subject, /^email:[a-f0-9]{64}$/);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_google_identity").get().count, 0);
  assert.equal(sql.prepare("SELECT email_verified_at IS NOT NULL AS verified, state FROM subscriber").get().verified, 1);
  assert.equal(clock, now);
});
