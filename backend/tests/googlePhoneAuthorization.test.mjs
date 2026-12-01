import assert from "node:assert/strict";
import test from "node:test";
import { handleGooglePhoneAuthorization } from "../googlePhoneAuthorization.mjs";
import { digestSessionToken, issueVerifiedSession, findActiveSession } from "../sessions.mjs";
import { createApprovedDistricts } from "../registrationCatalogs.mjs";
import { phoneAuthorizationCard } from "../providers/phoneAuthorizationCard.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

const origin = "https://safaqat-testing.pages.dev";
const t0 = 2082758400; // UTC midnight
const phone = "+201012345678";
const otherPhone = "+201112345678";
const previous = "+201512345678";

async function setup(t, base = origin) {
  const { database, sql } = databaseForTest(t);
  let now = t0;
  const env = {
    DB: database, APP_ORIGIN: base, GOOGLE_PENDING_ENROLLMENT_ENABLED: "true",
    ACCOUNTS_ENABLED: "true", GOOGLE_AUTH_ENABLED: "true",
    GMAIL_APP_PASSWORD: "synthetic-app-password-1234",
    PHONE_EMAIL_CODE_HMAC_SECRET: "12".repeat(32),
  };
  const sent = [];
  const links = [];
  let deliveryStatus = 200;
  let refreshStatus = 200;
  let scope = "https://www.googleapis.com/auth/gmail.send";
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, "manual");
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options.body.get("grant_type"), "refresh_token");
      assert.equal(options.body.get("scope"), "https://www.googleapis.com/auth/gmail.send");
      assert.equal(options.body.get("client_id"), env.GMAIL_CLIENT_ID);
      assert.equal(options.body.get("client_secret"), env.GMAIL_CLIENT_SECRET);
      assert.equal(options.body.get("refresh_token"), env.GMAIL_REFRESH_TOKEN);
      return Response.json({ token_type: "Bearer", access_token: "mock-token", scope }, { status: refreshStatus });
    }
    assert.equal(url, "https://gmail.googleapis.com/gmail/v1/users/safaqat.eg2026%40gmail.com/messages/send");
    assert.equal(options.headers.Authorization, "Bearer mock-token");
    const { raw } = JSON.parse(options.body);
    assert.match(raw, /^[a-zA-Z0-9_-]+$/);
    const message = Buffer.from(raw, "base64url").toString();
    assert.match(message, /^From: SAFAQAT <safaqat.eg2026@gmail.com>\r\nTo: <verified@example.test>\r\n/);
    const boundary = message.match(/multipart\/alternative; boundary="([^"]+)"/)[1];
    const [, plainPart, htmlPart] = message.split("--" + boundary);
    const decode = part => Buffer.from(part.split("\r\n\r\n")[1], "base64").toString();
    assert.match(plainPart, /Content-Type: text\/plain/);
    assert.match(htmlPart, /Content-Type: text\/html/);
    const code = decode(plainPart);
    const html = decode(htmlPart);
    assert.match(code, /^[0-9]{6}$/);
    assert.ok(html.includes(`>${code}</span>`));
    assert.equal(html.match(/class="safaqat-code"/g).length, 1);
    assert.doesNotMatch(html, /<script|<button/);
    assert.match(html, /<body bgcolor="#24082b"/);
    assert.ok(html.includes(base + "/images/otp-card/"));
    assert.ok(html.includes(base + "/confirm-phone/#"));
    assert.ok(message.includes("@" + new URL(base).hostname + ">"));
    assert.doesNotMatch(html, /right-instruction|922361/);
    links.push(html.match(/confirm-phone\/#([a-f0-9]{64})/)[1]);
    sent.push(code);
    return Response.json({}, { status: deliveryStatus });
  };
  const sendEmail = async (_env, { email, phone: recipientPhone, code, id, linkToken }) => {
    assert.equal(email, "verified@example.test");
    assert.match(recipientPhone, /^\+201[0125][0-9]{8}$/);
    assert.match(code, /^\d{6}$/);
    const html = phoneAuthorizationCard(code, linkToken, base);
    assert.ok(html.includes(`>${code}</span>`));
    assert.equal(html.match(/class="safaqat-code"/g).length, 1);
    assert.ok(html.includes(base + "/images/otp-card/"));
    links.push(linkToken);
    sent.push(code);
    return deliveryStatus === 200;
  };
  async function proof(browser = "a", subject = "subject", email = "verified@example.test") {
    const token = browser.repeat(64);
    sql.prepare(`
      INSERT INTO subscriber_google_flow
        (browser_digest, state_digest, nonce, verified_subject, verified_email, expires_at, draft_role)
      VALUES (?, ?, 'nonce', ?, ?, ?, 'merchant')
    `).run(await digestSessionToken(token), token, subject, email, now + 1800);
    return "__Host-safaqat_google_registration=" + token;
  }
  const cookie = await proof();
  const call = (action, body, { Cookie = cookie, Origin = base, ...init } = {}) => handleGooglePhoneAuthorization(
    new Request(base + (action === "complete" ? "/api/registration/complete" : "/api/auth/google/phone/" + action), {
      method: body === undefined ? "GET" : "POST",
      headers: { Cookie, Origin, "Content-Type": "application/json" },
      ...(body !== undefined && { body: JSON.stringify(body) }), ...init,
    }), env, { fetcher, sendEmail, clock: () => now },
  );
  return { sql, database, env, sent, links, call, proof, cookie, advance: seconds => { now += seconds; },
    setScope: value => { scope = value; },
    setRefreshStatus: value => { refreshStatus = value; },
    failDelivery: () => { deliveryStatus = 422; } };
}

test("delivery fails closed and a verified recipient cannot be supplied by the client", async t => {
  const { env, call, sent } = await setup(t);
  assert.equal((await call("status", undefined, { Cookie: "" })).status, 401);
  assert.equal((await call("start", { phone }, { Origin: "https://other.example" })).status, 403);
  assert.equal((await call("start", { phone: "+201612345678" })).status, 400);
  assert.equal((await call("start", { phone, email: "other@example.test" })).status, 400);
  delete env.GMAIL_APP_PASSWORD;
  const status = await call("status");
  assert.match(status.headers.get("Cache-Control"), /no-store/);
  assert.equal((await status.json()).deliveryReady, false);
  assert.equal((await call("start", { phone })).status, 503);
  assert.deepEqual(sent, []);
});

test("cooldown, browser binding, attempt exhaustion, expiration and single-use consumption", async t => {
  const { sql, call, sent, proof, advance } = await setup(t);
  const another = await proof("b");
  const first = await (await call("start", { phone })).json();
  assert.equal(first.challenge.phone, phone);
  assert.equal(first.challenge.resendIn, 60);
  assert.equal(first.challenge.expiresIn, 120);
  assert.equal(first.challenge.attemptsRemaining, 5);
  assert.equal("code" in first.challenge, false);
  assert.equal((await call("start", { phone: otherPhone }, { Cookie: another })).status, 429);
  assert.equal((await call("confirm", { id: first.challenge.id, code: sent[0] }, { Cookie: another })).status, 422);
  const wrong = sent[0] === "111111" ? "222222" : "111111";
  for (let attempt = 1; attempt <= 5; attempt++) {
    const report = await (await call("confirm", { id: first.challenge.id, code: wrong })).json();
    assert.equal(report.attemptsRemaining, 5 - attempt);
  }
  assert.equal((await call("confirm", { id: first.challenge.id, code: sent[0] })).status, 422);
  advance(60);
  const second = await (await call("start", { phone: otherPhone })).json();
  assert.notEqual(second.challenge.id, first.challenge.id);
  assert.equal((await call("confirm", { id: first.challenge.id, code: sent[0] })).status, 422);
  advance(119);
  assert.equal((await (await call("status")).json()).challenge.expiresIn, 1);
  // A challenge created by the previous release still expires at the new boundary.
  sql.prepare("UPDATE subscriber_email_phone_challenge SET expires_at = expires_at + 480 WHERE id = ?").run(second.challenge.id);
  advance(1);
  assert.equal((await call("confirm", { id: second.challenge.id, code: sent[1] })).status, 422);
  const third = await (await call("start", { phone: otherPhone })).json();
  const body = { id: third.challenge.id, code: sent[2] };
  const responses = await Promise.all([call("confirm", body), call("confirm", body)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 422]);
  const restored = await (await call("status")).json();
  assert.equal(restored.authorizedPhone, otherPhone);
  assert.equal(restored.challenge, null);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber").get().count, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_session").get().count, 0);
});

test("provider failure never makes a challenge usable", async t => {
  const { call, sent, failDelivery } = await setup(t);
  failDelivery();
  assert.equal((await call("start", { phone })).status, 503);
  const { challenge } = await (await call("status")).json();
  assert.equal(challenge.sent, false);
  assert.equal((await call("confirm", { id: challenge.id, code: sent[0] })).status, 422);
});

test("linked subscriber can change the contact with a matching active session and private history", async t => {
  const { call, sent, sql, database, cookie, advance } = await setup(t);
  sql.prepare(`INSERT INTO subscriber
    (id, role, phone, full_name, birth_date, governorate_code, district_code, address, latitude, longitude, created_at)
    VALUES ('owner','consumer',?,'Owner','1990-01-01','g','d','address',30,31,1)
  `).run(previous);
  for (const policy of ["terms","privacy","commission","sales_purchase","delivery"]) {
    sql.prepare("INSERT INTO subscriber_policy_acceptance VALUES ('owner',?,'v1',1)").run(policy);
  }
  sql.exec("UPDATE subscriber SET state='active', phone_verified_at=1 WHERE id='owner'");
  sql.exec("INSERT INTO subscriber_google_identity VALUES ('subject','owner',1)");
  const session = await issueVerifiedSession(database, { subscriberId: "owner", now: t0, expiresAt: t0 + 1800 });
  const owner = { Cookie: cookie + "; __Host-safaqat_session=" + session.token };
  assert.equal((await call("status")).status, 401);
  for (const target of [phone, otherPhone]) {
    const { challenge } = await (await call("start", { phone: target }, owner)).json();
    assert.equal((await call("confirm", { id: challenge.id, code: sent.at(-1) })).status, 401);
    assert.equal((await call("confirm", { id: challenge.id, code: sent.at(-1) }, owner)).status, 200);
    advance(60);
  }
  assert.equal((await (await call("status", undefined, owner)).json()).authorizedPhone, otherPhone);
  assert.deepEqual(sql.prepare("SELECT previous_phone FROM subscriber_email_phone_history ORDER BY id").all()
    .map(row => row.previous_phone), [previous, phone]);
  assert.deepEqual({ ...sql.prepare("SELECT phone, phone_verified_at, state FROM subscriber").get() },
    { phone: previous, phone_verified_at: 1, state: "active" });
  assert.equal((await findActiveSession(database, session.token, t0 + 120)).subscriberId, "owner");
});

test("enforces hourly and daily recipient limits across browser flows and resets at UTC midnight", async t => {
  const { call, sent, proof, advance } = await setup(t);
  for (let hour = 0; hour < 2; hour++) {
    const Cookie = await proof(hour ? "c" : "b");
    for (let i = 0; i < 5; i++) {
      assert.equal((await call("start", { phone }, { Cookie })).status, 200);
      advance(60);
    }
    const limited = await call("start", { phone }, { Cookie });
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error, "email_rate_limited");
    advance(3300);
  }
  const Cookie = await proof("d", "another-subject");
  const limited = await call("start", { phone }, { Cookie });
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: "email_daily_limit", retryAfter: 22 * 3600 });
  assert.equal(sent.length, 10);
  advance(22 * 3600);
  assert.equal((await call("start", { phone }, { Cookie: await proof("e") })).status, 200);
});

test("enforces the project-wide daily cap across recipients", async t => {
  const { call, sent, sql, proof } = await setup(t);
  const key = await crypto.subtle.importKey("raw", new Uint8Array(32).fill(0x12),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = Buffer.from(await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(JSON.stringify(["phone-email-project-day"])))).toString("hex");
  sql.prepare("INSERT INTO subscriber_auth_rate_limit VALUES ('challenge_issue', ?, ?, 99)").run(digest, t0);
  assert.equal((await call("start", { phone })).status, 200);
  const Cookie = await proof("b", "another-subject", "another@example.test");
  const limited = await call("start", { phone }, { Cookie });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, "email_daily_limit");
  assert.equal(sent.length, 1);
});

test("secure email link is scoped to the original flow and consumes the code atomically", async t => {
  const { call, proof, links, advance, sent } = await setup(t);
  const other = await proof("b", "different-subject");
  const device = await proof("c");
  const issued = await call("start", { phone });
  const result = await issued.json();
  assert.equal(issued.status, 200);
  assert.ok(!JSON.stringify(result).includes(links[0]));
  assert.equal((await call("confirm-link")).status, 405);
  assert.equal((await call("confirm-link", { token: links[0] }, { Cookie: other })).status, 422);
  assert.equal((await call("confirm-link", { token: links[0] }, { Cookie: device })).status, 422);
  const raced = await Promise.all([
    call("confirm-link", { token: links[0] }),
    call("confirm", { id: result.challenge.id, code: sent[0] }),
  ]);
  assert.deepEqual(raced.map(item => item.status).sort(), [200, 422]);
  const restored = await (await call("status", undefined, { Cookie: device })).json();
  assert.equal(restored.authorizedPhone, phone);
  advance(60);
  assert.equal((await call("start", { phone: otherPhone })).status, 200);
  advance(120);
  assert.equal((await call("confirm-link", { token: links[1] })).status, 422);
});

test("draft recovery is account and flow scoped, rejects documents and protects concurrent edits", async t => {
  const { call, proof } = await setup(t);
  const initial = await (await call("draft")).json();
  const permitted = { scope: initial.scope, revision: 0, step: 3, fields: { fullName: "Draft Name", draftPhone: "1012345678" } };
  assert.equal((await call("draft", { ...permitted, fields: { selfie: "forbidden" } })).status, 400);
  const saved = await call("draft", permitted);
  assert.deepEqual(await saved.json(), { revision: 1, step: 2 });
  assert.equal((await call("draft", permitted)).status, 409);
  const device = await proof("c");
  const restored = await (await call("draft", undefined, { Cookie: device })).json();
  assert.deepEqual(restored.fields, permitted.fields);
  assert.notEqual(restored.scope, initial.scope);
  assert.equal((await call("draft", { ...permitted, revision: 1 }, { Cookie: device })).status, 409);
  const other = await proof("d", "another-subject");
  assert.deepEqual((await (await call("draft", undefined, { Cookie: other })).json()).fields, {});
});


test("production enrollment authorizes only on its own origin and uses its own OTP links", async t => {
  const production = "https://safaqat-59e.pages.dev";
  const { env, call, sent } = await setup(t, production);
  env.ACCOUNTS_ENABLED = "false";
  assert.equal((await call("status", undefined, { Origin: origin })).status, 403);
  const result = await call("start", { phone });
  assert.equal(result.status, 200);
  const { challenge } = await result.json();
  assert.equal(challenge.expiresIn, 120);
  assert.equal((await call("confirm", { id: challenge.id, code: sent[0] })).status, 200);
});

test("Google and email OTP submit a versioned registration once and recover its receipt", async t => {
  const { env, call, proof, sent, sql } = await setup(t);
  assert.equal((await call("complete")).status, 503);
  env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED = "true";
  const policyVersions = { terms: "v1", privacy: "v1", commission: "v1", sales: "v1", delivery: "v1" };
  env.GOOGLE_REGISTRATION_POLICY_VERSIONS = JSON.stringify(policyVersions);
  sql.prepare("UPDATE subscriber_google_flow SET draft_role = 'consumer'").run();
  assert.equal((await call("complete", undefined, { Cookie: "" })).status, 401);
  assert.deepEqual(await (await call("complete")).json(), { policyVersions });
  const input = { accepted: true, revision: 2, policyVersions };
  assert.equal((await call("complete", input, { Origin: "https://other.example" })).status, 403);
  assert.equal((await call("complete", input)).status, 422);

  const { challenge } = await (await call("start", { phone })).json();
  assert.equal(challenge.expiresIn, 120);
  assert.equal((await call("confirm", { id: challenge.id, code: sent[0] })).status, 200);
  assert.equal((await call("confirm", { id: challenge.id, code: sent[0] })).status, 422);

  const { scope, revision } = await (await call("draft")).json();
  const [governorateCode, districts] = createApprovedDistricts().entries().next().value;
  const [districtCode] = districts;
  const fields = { fullName: "Example Consumer", consumerBirthDate: "1990-01-01", governorateCode,
    districtCode, address: "Example street", locationSource: "manual" };
  const save = (confirm, revision) => call("draft", { scope, revision, fields, step: 4, confirm });
  assert.equal((await save("basics", revision)).status, 200);
  assert.equal((await call("complete", { ...input, revision: 1 })).status, 422);
  assert.equal((await save("location", 1)).status, 200);
  assert.equal((await call("complete", { ...input, revision: 1 })).status, 409);
  assert.equal((await call("complete", { ...input, policyVersions: { ...policyVersions, privacy: "obsolete" } })).status, 409);
  const responses = await Promise.all([call("complete", input), call("complete", input)]);
  const statuses = responses.map(response => response.status).sort();
  assert.ok(JSON.stringify(statuses) === JSON.stringify([200, 201]) ||
    JSON.stringify(statuses) === JSON.stringify([201, 401]), JSON.stringify(statuses));
  const bodies = await Promise.all(responses.map(response => response.json()));
  const successfulIndex = responses.findIndex(response => response.status === 201);
  const submission = bodies[successfulIndex].submission;
  assert.equal(submission.state, "active");
  const sessionCookie = responses[successfulIndex].headers.get("Set-Cookie");
  assert.match(sessionCookie, /^__Host-safaqat_session=[0-9a-f]{64};/);
  const row = sql.prepare("SELECT * FROM subscriber_google_registration_submission").get();
  assert.deepEqual(JSON.parse(row.policy_versions), policyVersions);
  assert.equal(JSON.parse(row.confirmed_fields).latitude, undefined);
  assert.equal(sql.prepare("SELECT count(*) AS total FROM subscriber").get().total, 1);

  const device = await proof("d");
  const authenticatedCookie = device + "; " + sessionCookie.split(";")[0];
  assert.deepEqual(await (await call("complete", undefined, { Cookie: authenticatedCookie })).json(), { submission });
  assert.equal((await (await call("status", undefined, { Cookie: authenticatedCookie })).json()).authorizedPhone, phone);
  const other = await proof("e", "other-subject");
  assert.deepEqual(await (await call("complete", undefined, { Cookie: other })).json(), { policyVersions });
  sql.prepare("UPDATE subscriber_google_flow SET draft_role = 'supplier' WHERE verified_subject = 'other-subject'").run();
  assert.equal((await call("complete", input, { Cookie: other })).status, 422);
});
