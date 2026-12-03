import assert from "node:assert/strict";
import test from "node:test";
import { handleGoogleAuth } from "../googleAuthApi.mjs";
import { base64url } from "../googleOidc.mjs";
import { createPendingRegistration, verifyPendingRegistration } from "../pendingRegistration.mjs";
import { writePendingRegistrationCookie } from "../pendingRegistrationCookie.mjs";
import { completeRegistration } from "../registrationCompletion.mjs";
import { findActiveSession } from "../sessions.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

const origin = "https://safaqat-testing.pages.dev";
const route = origin + "/api/auth/google";
const now = 1_800_000_000;
const subject = "google-test-subject";
const clientId = "test.apps.googleusercontent.com";
const encoder = new TextEncoder();
const keys = await crypto.subtle.generateKey({
  name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256",
}, true, ["sign", "verify"]);
const jwk = { ...await crypto.subtle.exportKey("jwk", keys.publicKey), kid: "key", alg: "RS256", use: "sig" };

function cookie(response, name) {
  return response.headers.getSetCookie().find(value => value.startsWith(name + "="))?.split(";")[0];
}

function setup(t) {
  const { database, sql } = databaseForTest(t);
  const env = {
    APP_ORIGIN: origin, DB: database, GOOGLE_AUTH_ENABLED: "true",
    ACCOUNTS_ENABLED: "true", PENDING_REGISTRATION_ENABLED: "true",
    GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: "synthetic-google-secret",
  };
  const start = async () => {
    const result = await handleGoogleAuth(new Request(route + "/start", {
      method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.5" },
    }), env, { clock: () => now });
    assert.equal(result.status, 303);
    const authorization = new URL(result.headers.get("Location"));
    assert.equal(authorization.origin, "https://accounts.google.com");
    assert.equal(authorization.searchParams.has("prompt"), false);
    assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
    assert.equal(authorization.searchParams.get("redirect_uri"), route + "/callback");
    assert.match(result.headers.getSetCookie()[0], /Secure; HttpOnly; SameSite=Lax/);
    return {
      authorization,
      browserCookie: cookie(result, "__Host-safaqat_google_flow"),
      state: authorization.searchParams.get("state"),
    };
  };
  async function finish(flow, options = {}) {
    const { authorization, browserCookie, state } = flow;
    const fetcher = async (url, init) => {
      options.onFetch?.();
      assert.equal(init.redirect, "manual");
      if (url === "https://www.googleapis.com/oauth2/v3/certs") {
        if (options.keysRedirect) return Response.redirect("https://other.example/keys", 302);
        return Response.json({ keys: [jwk] });
      }
      assert.equal(url, "https://oauth2.googleapis.com/token");
      if (options.tokenRedirect) return Response.redirect("https://other.example/token", 307);
      assert.equal(init.body.get("redirect_uri"), route + "/callback");
      const challenge = await crypto.subtle.digest("SHA-256", encoder.encode(init.body.get("code_verifier")));
      assert.equal(base64url(new Uint8Array(challenge)), authorization.searchParams.get("code_challenge"));
      if (options.tokenError) {
        return Response.json({
          error: options.tokenError,
          error_description: "private upstream detail",
        }, { status: 400 });
      }
      const payload = {
        iss: "https://accounts.google.com", aud: clientId, exp: now + 300, iat: now,
        sub: subject, nonce: authorization.searchParams.get("nonce"),
        email: "test@example.test", email_verified: true, ...options.claims,
      };
      const parts = [{ alg: "RS256", kid: "key" }, payload]
        .map(value => base64url(encoder.encode(JSON.stringify(value)))).join(".");
      const signature = options.forge ? new Uint8Array(256) : new Uint8Array(
        await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, encoder.encode(parts)),
      );
      return Response.json({ id_token: parts + "." + base64url(signature) });
    };
    return handleGoogleAuth(new Request(
      route + "/callback?code=synthetic&state=" + state + (options.suffix ?? ""),
      { headers: { Cookie: browserCookie } },
    ), env, { fetcher, clock: () => options.now ?? now });
  }
  return { sql, database, env, start, finish };
}

function seedAccount(sql, state, linked) {
  sql.exec(`
    INSERT INTO subscriber
      (id, role, phone, email, full_name, birth_date, governorate_code,
       district_code, address, latitude, longitude, created_at)
    VALUES ('existing', 'consumer', '+201000000009', 'test@example.test', 'Test', '1990-01-01',
      'test', 'district', 'Test', 30, 31, 1);
    INSERT INTO subscriber_policy_acceptance VALUES
      ('existing', 'terms', 'v1', 1), ('existing', 'privacy', 'v1', 1),
      ('existing', 'commission', 'v1', 1), ('existing', 'sales_purchase', 'v1', 1),
      ('existing', 'delivery', 'v1', 1);
    UPDATE subscriber SET state = '${state}', phone_verified_at = 1, email_verified_at = 1;
  `);
  if (linked) sql.prepare("INSERT INTO subscriber_google_identity VALUES (?, 'existing', 1)").run(subject);
}

test("callback is browser-bound, rejects ambiguous parameters and consumes state exactly once", async t => {
  const { start, finish } = setup(t);
  const flow = await start();
  const onFetch = () => assert.fail("invalid callback reached Google");
  assert.equal((await finish({ ...flow, state: "a".repeat(64) }, { onFetch })).status, 400);
  assert.equal((await finish({ ...flow, browserCookie: "" }, { onFetch })).status, 400);
  assert.equal((await finish(flow, { suffix: "&code=duplicate", onFetch })).status, 400);
  assert.equal((await finish(flow, { now: now + 600, onFetch })).status, 400);
  const responses = await Promise.all([finish(flow), finish(flow)]);
  assert.deepEqual(responses.map(result => result.status).sort(), [303, 400]);
  assert.equal(responses.find(result => result.status === 303).headers.get("Location"), "/?google=registration_required");
});

test("invalid signatures and identity claims never issue a session or registration proof", async t => {
  const { start, finish, sql } = setup(t);
  seedAccount(sql, "active", true);
  for (const options of [
    { forge: true }, { claims: { nonce: "wrong" } }, { claims: { aud: "another-client" } },
    { claims: { iss: "https://untrusted.test" } }, { claims: { exp: now } },
    { claims: { email_verified: false } },
  ]) {
    const response = await finish(await start(), options);
    assert.equal(response.headers.get("Location"), "/?google=failed");
    assert.equal(cookie(response, "__Host-safaqat_session"), undefined);
  }
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_session").get().n, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_google_flow").get().n, 0);
});

test("only an active linked subscriber receives the existing audited session", async t => {
  const { start, finish, sql, database } = setup(t);
  seedAccount(sql, "incomplete", true);
  assert.equal(cookie(await finish(await start()), "__Host-safaqat_session"), undefined);
  sql.exec("UPDATE subscriber SET state = 'active'");
  const response = await finish(await start());
  const session = cookie(response, "__Host-safaqat_session").split("=")[1];
  assert.equal((await findActiveSession(database, session, now)).subscriberId, "existing");
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_audit_event WHERE event_type = 'session_issued'").get().n, 1);
  assert.equal(cookie(await finish(await start()), "__Host-safaqat_session"), undefined);
});

test("staging pending enrollment exposes the verified email only to the proof holder", async t => {
  const { start, finish, env, sql } = setup(t);
  env.PENDING_REGISTRATION_ENABLED = "false";
  assert.equal((await finish(await start())).headers.get("Location"), "/?google=failed");
  env.GOOGLE_PENDING_ENROLLMENT_ENABLED = "true";
  const callback = await finish(await start(), { claims: { email: "verified@example.test" } });
  assert.equal(callback.headers.get("Location"), "/?google=registration_required");
  assert.equal(cookie(callback, "__Host-safaqat_session"), undefined);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber").get().count, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_google_identity").get().count, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_session").get().count, 0);

  const proof = cookie(callback, "__Host-safaqat_google_registration");
  const status = (cookies, time = now, options = {}) => handleGoogleAuth(
    new Request(route + "/status", { headers: { Cookie: cookies, ...options } }),
    env, { clock: () => time },
  );
  assert.equal((await status("")).status, 401);
  assert.equal((await status("__Host-safaqat_google_registration=" + "a".repeat(64))).status, 401);
  assert.equal((await status(proof, now + 1800)).status, 401);
  assert.equal((await status(proof, now, { Origin: "https://other.example" })).status, 403);
  const result = await status(proof);
  assert.match(result.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(await result.json(), {
    state: "pending_enrollment", email: "verified@example.test", expiresAt: now + 1800, expiresIn: 1800,
  });
  assert.equal((await (await status(proof, now + 1799)).json()).expiresIn, 1);
});

test("staging classifies callback failures without forwarding provider details or weakening state binding", async t => {
  const { start, finish, env, sql } = setup(t);
  env.GOOGLE_PENDING_ENROLLMENT_ENABLED = "true";
  const flow = await start();
  const missingCookie = await finish({ ...flow, browserCookie: "" }, {
    onFetch: () => assert.fail("missing browser cookie reached Google"),
  });
  assert.equal(missingCookie.headers.get("Location"), "/?google=failed&reason=browser_cookie");
  const wrongState = await finish({ ...flow, state: "b".repeat(64) }, {
    onFetch: () => assert.fail("wrong state reached Google"),
  });
  assert.equal(wrongState.headers.get("Location"), "/?google=failed&reason=flow_state");
  assert.equal(wrongState.headers.get("Set-Cookie"), null);
  for (const [options, reason] of [
    [{ tokenError: "invalid_client" }, "token_client"],
    [{ tokenError: "invalid_grant" }, "token_grant"],
    [{ tokenError: "private_provider_value" }, "token_exchange"],
    [{ tokenRedirect: true }, "token_exchange"],
    [{ keysRedirect: true }, "identity_keys"],
    [{ claims: { nonce: "invalid" } }, "identity_nonce"],
    [{ forge: true }, "identity_invalid"],
  ]) {
    const response = await finish(await start(), options);
    assert.equal(response.headers.get("Location"), "/?google=failed&reason=" + reason);
    assert.equal(cookie(response, "__Host-safaqat_session"), undefined);
  }
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_google_flow WHERE verified_email IS NOT NULL").get().count, 0);
});

test("staging shows the linked user's verified Google email only with the active session", async t => {
  const { start, finish, env, sql } = setup(t);
  env.GOOGLE_PENDING_ENROLLMENT_ENABLED = "true";
  seedAccount(sql, "active", true);
  const callback = await finish(await start(), { claims: { email: "current@example.test" } });
  assert.equal(callback.headers.get("Location"), "/?google=signed_in");
  const proof = cookie(callback, "__Host-safaqat_google_registration");
  const session = cookie(callback, "__Host-safaqat_session");
  const status = value => handleGoogleAuth(new Request(route + "/status", {
    headers: { Cookie: value },
  }), env, { clock: () => now });
  assert.equal((await status(proof)).status, 401);
  assert.equal((await status(session)).status, 401);
  assert.deepEqual(await (await status(proof + "; " + session)).json(), {
    state: "signed_in", email: "current@example.test", expiresAt: now + 1800, expiresIn: 1800,
  });
});

test("role-bound enrollment survives overlapping starts, refresh and navigation until expiry", async t => {
  const { env, finish, sql } = setup(t);
  env.PENDING_REGISTRATION_ENABLED = "false";
  env.GOOGLE_PENDING_ENROLLMENT_ENABLED = "true";
  const request = (path, headers = {}, method = "GET", time = now) => handleGoogleAuth(
    new Request(route + path, { method, headers }),
    env, { clock: () => time },
  );
  const begin = (role, proof, time) => request("/start?role=" + role, {
    Origin: origin, "CF-Connecting-IP": "192.0.2.7", ...(proof && { Cookie: proof }),
  }, "POST", time);

  const starts = [await begin("courier"), await begin("supplier")];
  const flows = starts.map(response => {
    const url = new URL(response.headers.get("Location"), origin);
    assert.equal(url.pathname, "/api/auth/google/authorize");
    const state = url.searchParams.get("state");
    const browserCookie = cookie(response, "__Host-safaqat_google_flow_" + state);
    assert.ok(browserCookie);
    assert.match(response.headers.getSetCookie()[0], /Secure; HttpOnly; SameSite=Lax/);
    return { state, browserCookie, path: "/authorize?state=" + state };
  });
  assert.equal((await request(flows[0].path)).headers.get("Location"),
    "/?google=failed&reason=browser_cookie");
  assert.equal((await request(flows[0].path, { Cookie: flows[1].browserCookie })).headers.get("Location"),
    "/?google=failed&reason=browser_cookie");
  const both = flows.map(flow => flow.browserCookie).join("; ");
  for (const flow of flows) {
    const redirect = await request(flow.path, { Cookie: both });
    flow.authorization = new URL(redirect.headers.get("Location"));
    assert.equal(flow.authorization.origin, "https://accounts.google.com");
    assert.equal(flow.authorization.searchParams.get("state"), flow.state);
    assert.equal(flow.authorization.searchParams.has("prompt"), false);
  }
  const callback = await finish({ ...flows[0], browserCookie: both });
  assert.equal(callback.headers.get("Location"), "/?registration=courier");
  assert.equal(cookie(callback, "__Host-safaqat_session"), undefined);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber").get().n, 0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_session").get().n, 0);
  assert.equal((await finish(flows[0], { onFetch: () => assert.fail("callback replay reached Google") }))
    .headers.get("Location"), "/?google=failed&reason=flow_state");

  const proof = cookie(callback, "__Host-safaqat_google_registration");
  const status = () => request("/status", { Cookie: proof });
  for (const refresh of [await status(), await status()]) {
    assert.deepEqual(await refresh.json(), {
      state: "pending_enrollment", email: "test@example.test", role: "courier",
      expiresAt: now + 1800, expiresIn: 1800,
    });
  }
  const reused = await begin("supplier", proof);
  assert.equal(reused.headers.get("Location"), "/?registration=supplier");
  assert.equal(reused.headers.get("Set-Cookie"), null);
  assert.equal((await request("/status", { Cookie: proof }, "GET", now + 1800)).status, 401);
  assert.match((await begin("supplier", proof, now + 1800)).headers.get("Location"), /^\/api\/auth\/google\/authorize\?/);
  assert.equal((await begin("administrator")).status, 400);
});

test("new Google identity is linked atomically through normal phone-verified registration", async t => {
  const { start, finish, sql, database } = setup(t);
  seedAccount(sql, "active", false);
  const callback = await finish(await start(), { claims: { email: "verified-enrollment@example.test" } });
  assert.equal(cookie(callback, "__Host-safaqat_session"), undefined);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_google_identity").get().n, 0);
  const googleCookie = cookie(callback, "__Host-safaqat_google_registration");
  const key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const phone = "+201000000001";
  const pending = await createPendingRegistration(database, key, {
    phone, rateSubject: "test", now, expiresAt: now + 300,
  });
  const policyVersions = new Map(["terms", "privacy", "commission", "sales_purchase", "delivery"]
    .map(policy => [policy, "v1"]));
  const catalogs = {
    today: "2026-11-28", districts: new Map([["test", new Set(["district"])]]),
    activities: new Set(), policyVersions,
  };
  const complete = (proof = googleCookie) => completeRegistration({
    database, key, catalogs, now: now + 2, googleEnabled: true, googleRequired: true,
    request: new Request(origin + "/api/registration/complete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: writePendingRegistrationCookie(pending, now).split(";")[0] + "; " + proof,
      },
      body: JSON.stringify({
        role: "consumer", phone, email: "forged@example.test", fullName: "Test Subscriber", birthDate: "1990-01-01",
        governorateCode: "test", districtCode: "district", address: "Test", latitude: 30,
        longitude: 31, policyVersions: Object.fromEntries(policyVersions),
      }),
    }),
  });
  assert.equal((await complete()).status, 422);
  assert.equal(await verifyPendingRegistration(database, key, {
    id: pending.id, proof: pending.proof, sender: phone, purpose: "registration",
  }, now + 1), true);
  assert.deepEqual((await complete("")).body, { error: "google_verification_required" });
  assert.deepEqual((await complete("__Host-safaqat_google_registration=" + "a".repeat(64))).body,
    { error: "google_verification_required" });
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber").get().n, 1);
  const results = await Promise.all([complete(), complete()]);
  assert.equal(results.filter(result => result.status === 201).length, 1);
  assert.equal(results.find(result => result.status === 201).body.activated, false);
  const linked = sql.prepare(`
    SELECT subscriber.id, state, role, email FROM subscriber_google_identity AS google
    JOIN subscriber ON subscriber.id = google.subscriber_id WHERE google.subject = ?
  `).get(subject);
  assert.notEqual(linked.id, "existing");
  assert.equal(linked.state, "incomplete");
  assert.equal(linked.role, "consumer");
  assert.equal(linked.email, "verified-enrollment@example.test");
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_google_flow").get().n, 0);
});

test("only the verified staging tester can restart enrollment, while other users can switch accounts", async t => {
  const { database, env, start, finish, sql } = setup(t);
  env.GOOGLE_PENDING_ENROLLMENT_ENABLED = "true";
  seedAccount(sql, "active", true);
  const signedIn = await finish(await start());
  const session = cookie(signedIn, "__Host-safaqat_session").split("=")[1];
  const first = cookie(await finish(await start(), { claims: { sub: "first-pending" } }),
    "__Host-safaqat_google_registration");
  const other = cookie(await finish(await start(), {
    claims: { sub: "other-browser", email: "other@example.test" },
  }),
    "__Host-safaqat_google_registration");
  const call = (path, options) => handleGoogleAuth(new Request(route + path, options), env, { clock: () => now });
  const status = Cookie => call("/status", { headers: { Cookie } });
  const action = (mode, Cookie, Origin = origin) => call("/start?mode=" + mode + "&role=merchant", {
    method: "POST", headers: { Cookie, Origin, "CF-Connecting-IP": "192.0.2.5" },
  });
  env.GOOGLE_ENROLLMENT_RESTART_ENABLED = "true";
  assert.equal((await call("/start?mode=restart&role=merchant", { headers: { Cookie: first } })).status, 405);
  assert.equal((await action("restart", first, "https://untrusted.example")).status, 403);
  assert.equal((await action("restart", first)).status, 403);
  assert.equal((await (await status(first)).json()).canRestartEnrollment, undefined);
  env.GOOGLE_RESTART_TESTER_EMAIL_SHA256 = Buffer.from(
    await crypto.subtle.digest("SHA-256", encoder.encode("test@example.test")),
  ).toString("hex");
  assert.equal((await (await status(first)).json()).canRestartEnrollment, true);
  assert.equal((await (await status(other)).json()).canRestartEnrollment, undefined);
  assert.equal((await action("restart", other)).status, 403);
  assert.equal((await action("restart", "")).status, 403);
  const production = "https://safaqat-59e.pages.dev";
  const productionEnv = { ...env, APP_ORIGIN: production, GOOGLE_ENROLLMENT_RESTART_ENABLED: "false" };
  const prod = await handleGoogleAuth(new Request(
    production + "/api/auth/google/start?mode=restart&role=merchant",
    { method: "POST", headers: { Origin: production, Cookie: first } },
  ), productionEnv, { clock: () => now });
  assert.equal(prod.status, 404);
  const prodStatus = await handleGoogleAuth(new Request(
    production + "/api/auth/google/status", { headers: { Cookie: first } },
  ), productionEnv, { clock: () => now });
  assert.equal((await prodStatus.json()).canRestartEnrollment, undefined);

  const switched = await action("switch", other);
  assert.equal((await status(other)).status, 401);
  const path = switched.headers.get("Location").replace("/api/auth/google", "");
  const state = new URL(path, origin).searchParams.get("state");
  const flowCookie = cookie(switched, "__Host-safaqat_google_flow_" + state);
  const authorize = await call(path, { headers: { Cookie: flowCookie } });
  const google = new URL(authorize.headers.get("Location"));
  assert.equal(google.searchParams.get("prompt"), "select_account");
  const callback = await finish({ authorization: google, browserCookie: flowCookie, state },
    { claims: { sub: "switched-pending" } });
  assert.equal(callback.headers.get("Location"), "/?registration=merchant");
  const changed = cookie(callback, "__Host-safaqat_google_registration");
  assert.equal((await status(changed)).status, 200);

  const restarted = await action("restart", first);
  assert.equal(restarted.headers.get("Location"), "/?registration=merchant");
  assert.match(restarted.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal((await status(first)).status, 401);
  assert.equal((await status(changed)).status, 200);
  const expired = await handleGoogleAuth(new Request(route + "/start?mode=restart&role=merchant", {
    method: "POST", headers: { Origin: origin, Cookie: changed },
  }), env, { clock: () => now + 1800 });
  assert.equal(expired.status, 403);
  assert.equal((await findActiveSession(database, session, now)).subscriberId, "existing");
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber").get().n, 1);
});

test("adult account-only OAuth cannot start without age confirmation for any subscriber role", async t => {
  const { env, sql } = setup(t);
  Object.assign(env, {
    GOOGLE_ACCOUNT_ONLY_REGISTRATION: "true",
    GOOGLE_REGISTRATION_REQUIRED: "true",
    GOOGLE_PENDING_ENROLLMENT_ENABLED: "true",
    GOOGLE_REGISTRATION_SUBMISSION_ENABLED: "true",
    GOOGLE_REGISTRATION_POLICY_VERSIONS: JSON.stringify({ terms: "account-test", privacy: "privacy-test" }),
  });
  const submit = (role, body) => handleGoogleAuth(new Request(route + "/start?role=" + role, {
    method: "POST",
    headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.5", "Content-Type": "application/x-www-form-urlencoded" },
    body,
  }), env, { clock: () => now });
  const roles = ["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"];
  for (const role of roles) {
    const rejected = await submit(role, "adult=0");
    assert.equal(rejected.status, 403);
    assert.equal((await rejected.json()).error, "adult_confirmation_required");
    assert.equal(rejected.headers.get("Set-Cookie"), null);
  }
  assert.equal(sql.prepare("SELECT count(*) AS total FROM subscriber_google_flow").get().total, 0);
  for (const role of roles) {
    const started = await submit(role, "adult=1");
    assert.equal(started.status, 303);
    const authorize = new URL(started.headers.get("Location"), origin);
    const state = authorize.searchParams.get("state");
    const cookie = started.headers.getSetCookie()[0].split(";")[0];
    const authorized = await handleGoogleAuth(new Request(authorize, { headers: { Cookie: cookie } }), env, { clock: () => now });
    assert.equal(authorized.status, 303);
    const google = new URL(authorized.headers.get("Location"));
    assert.equal(google.origin, "https://accounts.google.com");
    assert.match(google.searchParams.get("nonce"), /^adult_[a-zA-Z0-9_-]{43}$/);
    assert.ok(state);
  }
});
