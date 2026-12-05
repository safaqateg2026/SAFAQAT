import assert from "node:assert/strict";
import test from "node:test";
import { handleSupabaseEmailPasswordAuth } from "../supabaseEmailPasswordAuth.mjs";
import { createAccountApi } from "../accountApi.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

const origin = "https://safaqat-testing.pages.dev";
const project = "https://yeahyeyvzohofocpberr.supabase.co";
const key = "sb_publishable_test_12345678901234567890";
const userId = "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0";
const versions = { terms: "terms-demo-draft-v1", privacy: "privacy-demo-draft-v1" };

function setup(t) {
  const { database, sql } = databaseForTest(t, { exclude: ["0039_delegated_admin_rbac_foundation.sql"] });
  const env = {
    APP_ORIGIN: origin, SUPABASE_URL: project, SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_EMAIL_AUTH_ENABLED: "true", SUPABASE_EMAIL_REGISTRATION_ENABLED: "true",
    SUPABASE_EMAIL_POLICY_VERSIONS: JSON.stringify(versions),
    AUTH_HMAC_SECRET: "a".repeat(64), DB: database,
  };
  const call = (path, { method = "GET", body, cookie } = {}, fetcher = fetch) => handleSupabaseEmailPasswordAuth(
    new Request(origin + path, {
      method,
      headers: {
        ...(method !== "GET" && { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.18" }),
        ...(cookie && { Cookie: cookie }),
      },
      ...(body && { body: JSON.stringify(body) }),
    }), env, { clock: () => 1_800_000_000, fetcher },
  );
  return { env, sql, call };
}

function authSettings() {
  return Response.json({ external: { email: true }, disable_signup: false, mailer_autoconfirm: false });
}

function cookie(response) {
  const item = response.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_demo_session="));
  return item?.split(";")[0];
}

function userResponse(confirmed = true) {
  return Response.json({ id: userId, email: "visitor@example.test", email_confirmed_at: confirmed ? "2026-12-05T10:00:00Z" : null, user_metadata: { preferred_role: "supplier" } });
}

test("public registration is enabled independently of owner auth and submits no password to D1", async t => {
  const { call, sql } = setup(t);
  let request;
  const result = await call("/api/auth/supabase/register", {
    method: "POST", body: { nickname: "Test Visitor", email: "visitor@example.test", password: "demo-password-123", confirmPassword: "demo-password-123", role: "supplier", termsAccepted: true, ageEligible: true, termsVersion: versions.terms, privacyVersion: versions.privacy },
  }, async (url, init) => {
    if (url.endsWith("/auth/v1/settings")) return authSettings();
    request = { url, init };
    return Response.json({ user: { id: userId, email: "visitor@example.test", identities: [] } });
  });
  assert.equal(result.status, 202);
  assert.ok(request.url.startsWith(`${project}/auth/v1/signup?redirect_to=`));
  assert.equal(request.init.headers.apikey, key);
  assert.equal(JSON.parse(request.init.body).password, "demo-password-123");
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_native_account").get().count, 0);
  assert.deepEqual({ ...sql.prepare("SELECT terms_version, privacy_version, age_eligible FROM subscriber_supabase_policy_acceptance WHERE supabase_user_id = ?").get(userId) }, {
    terms_version: versions.terms, privacy_version: versions.privacy, age_eligible: 1,
  });
});

test("login seals provider tokens in an HttpOnly cookie and status restores account-only identity", async t => {
  const { call } = setup(t);
  let calls = 0;
  const fetcher = async (url, init) => {
    calls += 1;
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      assert.equal(init.headers.apikey, key);
      return Response.json({ access_token: "test-access-token-not-cookie", refresh_token: "test-refresh-token-not-cookie" });
    }
    if (url.endsWith("/auth/v1/user")) return userResponse();
    throw new Error("unexpected auth request");
  };
  const login = await call("/api/auth/supabase/login", { method: "POST", body: { email: "visitor@example.test", password: "demo-password-123" } }, fetcher);
  assert.equal(login.status, 200);
  const browserCookie = cookie(login);
  assert.match(login.headers.get("Set-Cookie"), /Secure; HttpOnly; SameSite=Lax/);
  assert.ok(browserCookie);
  assert.equal(login.headers.get("Set-Cookie").includes("test-access-token"), false);
  const status = await call("/api/auth/supabase/status", { cookie: browserCookie }, fetcher);
  assert.deepEqual(await status.json(), { state: "account_only", email: "visitor@example.test", preferredRole: "supplier" });
  assert.equal(calls, 3);
});

test("recovery stays enumeration-resistant and email confirmation establishes only a verified session", async t => {
  const { call } = setup(t);
  let recoveryUrl = "";
  const recovery = await call("/api/auth/supabase/recovery", { method: "POST", body: { email: "visitor@example.test" } }, async url => {
    recoveryUrl = url;
    return new Response(null, { status: 204 });
  });
  assert.equal(recovery.status, 200);
  assert.equal((await recovery.json()).state, "instructions_if_account_exists");
  assert.match(recoveryUrl, /\/auth\/v1\/recover\?redirect_to=/);

  const unverified = await call("/api/auth/supabase/session", {
    method: "POST", body: { access_token: "unverified", refresh_token: "refresh" },
  }, async () => userResponse(false));
  assert.equal(unverified.status, 401);
  assert.match(unverified.headers.get("Set-Cookie"), /Max-Age=0/);

  const confirmed = await call("/api/auth/supabase/session", {
    method: "POST", body: { access_token: "verified", refresh_token: "refresh" },
  }, async () => userResponse(true));
  assert.equal(confirmed.status, 200);
  assert.ok(cookie(confirmed));

  const verifiedLink = await call("/api/auth/supabase/verify", {
    method: "POST", body: { token_hash: "a".repeat(64), type: "email" },
  }, async (url, init) => {
    if (url.endsWith("/auth/v1/verify")) {
      assert.deepEqual(JSON.parse(init.body), { token_hash: "a".repeat(64), type: "email" });
      return Response.json({ access_token: "verified", refresh_token: "refresh" });
    }
    return userResponse(true);
  });
  assert.equal(verifiedLink.status, 200);
  assert.equal((await verifiedLink.json()).state, "email_confirmed");
  assert.ok(cookie(verifiedLink));
});

test("confirmation resend is rate limited, enumeration resistant, and uses the signed hook path", async t => {
  const { call, sql } = setup(t);
  const requests = [];
  const fetcher = async (url, init) => {
    if (url.endsWith("/auth/v1/settings")) return authSettings();
    requests.push({ url, init });
    return new Response(null, { status: 200 });
  };
  const body = { email: "visitor@example.test" };
  for (let n = 0; n < 3; n += 1) {
    const response = await call("/api/auth/supabase/resend-confirmation", { method: "POST", body }, fetcher);
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { state: "confirmation_if_eligible" });
  }
  const limited = await call("/api/auth/supabase/resend-confirmation", { method: "POST", body }, fetcher);
  assert.equal(limited.status, 429);
  assert.equal(requests.length, 3);
  assert.ok(requests.every(({ url }) => url.startsWith(`${project}/auth/v1/resend?redirect_to=`)));
  assert.ok(requests.every(({ init }) => init.method === "POST" && init.headers.apikey === key &&
    JSON.stringify(JSON.parse(init.body)) === JSON.stringify({ type: "signup", email: body.email })));
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_auth_rate_limit WHERE action = 'confirmation_resend'").get().count, 1);
});

test("password recovery changes password and logout revokes the provider session", async t => {
  const { call } = setup(t);
  const operations = [];
  const cookieValue = cookie(await call("/api/auth/supabase/session", {
    method: "POST", body: { access_token: "access", refresh_token: "refresh" },
  }, async () => userResponse()));
  const reset = await call("/api/auth/supabase/reset", {
    method: "POST", cookie: cookieValue, body: { password: "new-password-123", confirmPassword: "new-password-123" },
  }, async (url, init) => {
    operations.push([url, init.method]);
    return url.endsWith("/auth/v1/user") ? userResponse() : Response.json({ id: userId });
  });
  assert.equal(reset.status, 200);
  assert.deepEqual(operations.at(-1), [`${project}/auth/v1/user`, "PUT"]);

  const logout = await call("/api/auth/supabase/logout", { method: "POST", body: {}, cookie: cookieValue }, async (url, init) => {
    operations.push([url, init.method]);
    return new Response(null, { status: 204 });
  });
  assert.equal(logout.status, 204);
  assert.ok(logout.headers.get("Set-Cookie").includes("Max-Age=0"));
  assert.deepEqual(operations.at(-1), [`${project}/auth/v1/logout`, "POST"]);
});

test("account deletion requires an available server key, password reauthentication, and the same identity", async t => {
  const { env, call, sql } = setup(t);
  const sessionCookie = cookie(await call("/api/auth/supabase/session", {
    method: "POST", body: { access_token: "access", refresh_token: "refresh" },
  }, async () => userResponse()));
  let providerCalls = 0;
  const unavailable = await call("/api/auth/supabase/delete", {
    method: "POST", cookie: sessionCookie, body: { password: "demo-password-123" },
  }, async () => { providerCalls += 1; throw new Error("unexpected request"); });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error, "account_deletion_not_configured");
  assert.equal(providerCalls, 0);

  env.SUPABASE_SECRET_KEY = `sb_secret_${"s".repeat(32)}`;
  await sql.prepare(`INSERT INTO subscriber_supabase_policy_acceptance
    (id, supabase_user_id, terms_version, privacy_version, age_eligible, accepted_at)
    VALUES ('test-consent', ?1, 'terms-v1', 'privacy-v1', 1, 1)`).run(userId);
  let adminDeleteCount = 0;
  const deleted = await call("/api/auth/supabase/delete", {
    method: "POST", cookie: sessionCookie, body: { password: "demo-password-123" },
  }, async (url, init) => {
    providerCalls += 1;
    if (url.endsWith("/auth/v1/user")) return userResponse();
    if (url.endsWith("/auth/v1/token?grant_type=password")) {
      assert.equal(JSON.parse(init.body).password, "demo-password-123");
      return Response.json({ access_token: "reauthenticated-access" });
    }
    if (url.endsWith("/auth/v1/admin/users/" + userId)) {
      adminDeleteCount += 1;
      assert.equal(init.method, "DELETE");
      assert.equal(init.headers.apikey, env.SUPABASE_SECRET_KEY);
      assert.equal(init.headers.Authorization, `Bearer ${env.SUPABASE_SECRET_KEY}`);
      return new Response(null, { status: 204 });
    }
    throw new Error("unexpected auth request");
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { state: "account_deleted" });
  assert.equal(adminDeleteCount, 1);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_supabase_policy_acceptance WHERE supabase_user_id = ?").get(userId).count, 0);
  assert.match(deleted.headers.get("Set-Cookie"), /Max-Age=0/);
});

test("registration rejects disabled and wrong-origin attempts", async t => {
  const { env, call } = setup(t);
  env.SUPABASE_EMAIL_REGISTRATION_ENABLED = "false";
  const disabled = await call("/api/auth/supabase/register", { method: "POST", body: {} });
  assert.equal(disabled.status, 503);
  const wrongOriginRequest = new Request(origin + "/api/auth/supabase/login", {
    method: "POST", headers: { Origin: "https://attacker.example", "Content-Type": "application/json" }, body: JSON.stringify({ email: "a@example.test", password: "not-a-real-password" }),
  });
  assert.equal((await handleSupabaseEmailPasswordAuth(wrongOriginRequest, env)).status, 403);
});

test("provider settings fail closed when Supabase Email is disabled or auto-confirm bypasses email proof", async t => {
  const { call } = setup(t);
  const config = await call("/api/auth/supabase/config", {}, async () => Response.json({
    external: { email: false }, disable_signup: false, mailer_autoconfirm: false,
  }));
  assert.deepEqual(await config.json(), { enabled: true, registrationEnabled: false, policyVersions: versions });
  const autoConfirmed = await call("/api/auth/supabase/config", {}, async () => Response.json({
    external: { email: true }, disable_signup: false, mailer_autoconfirm: true,
  }));
  assert.equal((await autoConfirmed.json()).registrationEnabled, false);
});

test("account session contract receives server-resolved D1 roles from Supabase identity", async () => {
  const api = createAccountApi({
    database: {}, origin, clock: () => 1_800_000_000,
    resolveActor: async () => ({
      accountId: userId, email: "visitor@example.test", preferredRole: "supplier", accountState: "active",
      subscriberId: "existing-subscriber", memberState: "active", memberRole: "supplier", expiresAt: 1_800_100_000,
    }),
  });
  const response = await api(new Request(origin + "/api/account/session"));
  assert.deepEqual(await response.json(), {
    state: "member", role: "supplier", registeredRole: "supplier", expiresAt: 1_800_100_000,
  });
});
