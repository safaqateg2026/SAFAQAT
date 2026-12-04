import assert from "node:assert/strict";
import test from "node:test";
import { handleSupabaseGoogleAuth, supabaseAuthConfigured } from "../supabaseGoogleAuthApi.mjs";
import { handleGoogleEnrollmentStatus } from "../googleAuthApi.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

const origin = "https://safaqat-testing.pages.dev";
const project = "https://yeahyeyvzohofocpberr.supabase.co";
const route = origin + "/api/auth/google";
const now = 1_800_000_000;

function setup(t) {
  const { database, sql } = databaseForTest(t, { exclude: ["0039_delegated_admin_rbac_foundation.sql"] });
  const env = {
    APP_ORIGIN: origin,
    DB: database,
    AUTH_HMAC_SECRET: "a".repeat(64),
    GOOGLE_AUTH_ENABLED: "false",
    GOOGLE_PENDING_ENROLLMENT_ENABLED: "true",
    GOOGLE_REGISTRATION_REQUIRED: "true",
    GOOGLE_ACCOUNT_ONLY_REGISTRATION: "true",
    GOOGLE_REGISTRATION_SUBMISSION_ENABLED: "true",
    GOOGLE_REGISTRATION_POLICY_VERSIONS: JSON.stringify({ terms: "terms-v1", privacy: "privacy-v1" }),
    ACCOUNTS_ENABLED: "true",
    PAYMENTS_ENABLED: "false",
    DELIVERY_ENABLED: "false",
    SUPABASE_AUTH_ENABLED: "true",
    SUPABASE_URL: project,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_12345678901234567890",
  };
  return { database, sql, env };
}

function cookie(response, prefix) {
  return response.headers.getSetCookie().find(value => value.startsWith(prefix))?.split(";")[0];
}

async function start(env, role = "consumer") {
  const response = await handleSupabaseGoogleAuth(new Request(`${route}/start?role=${role}`, {
    method: "POST",
    headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.8", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1",
  }), env, { clock: () => now });
  return response;
}

test("Supabase Google is configured without enabling alternate subscriber providers", t => {
  const { env } = setup(t);
  assert.equal(supabaseAuthConfigured(env), true);
  env.SUPABASE_PUBLISHABLE_KEY = "";
  assert.equal(supabaseAuthConfigured(env), false);
});

test("Google-first start uses Supabase authorization and server-held PKCE", async t => {
  const { database, sql, env } = setup(t);
  const response = await start(env);
  assert.equal(response.status, 303);
  const location = new URL(response.headers.get("Location"));
  assert.equal(location.origin, project);
  assert.equal(location.pathname, "/auth/v1/authorize");
  assert.equal(location.searchParams.get("provider"), "google");
  assert.equal(location.searchParams.get("redirect_to"), origin);
  assert.equal(location.searchParams.get("code_challenge_method"), "s256");
  assert.match(location.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_google_flow WHERE verifier IS NOT NULL").get().count, 1);
  assert.match(response.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_google_flow=")),
    /Secure; HttpOnly; SameSite=Lax/);
});

test("Supabase callback validates a Google identity and returns the existing role-bound enrollment flow", async t => {
  const { database, sql, env } = setup(t);
  const started = await start(env);
  const flowCookie = cookie(started, "__Host-safaqat_google_flow=");
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    assert.equal(url, `${project}/auth/v1/token?grant_type=pkce`);
    assert.equal(init.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY);
    const body = JSON.parse(init.body);
    assert.equal(body.auth_code, "demo-auth-code");
    assert.match(body.code_verifier, /^[0-9a-f]{64}$/);
    return Response.json({
      access_token: "provider-session-not-retained",
      token_type: "bearer",
      user: {
        id: "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0",
        email: "demo@example.test",
        email_confirmed_at: new Date(now * 1000).toISOString(),
        app_metadata: { provider: "google", providers: ["google"] },
        identities: [{ provider: "google", id: "google-id", identity_data: { sub: "google-subject" } }],
      },
    });
  };
  const response = await handleSupabaseGoogleAuth(new Request(`${route}/callback?code=demo-auth-code`, {
    headers: { Cookie: flowCookie },
  }), env, { fetcher, clock: () => now });
  assert.equal(calls.length, 1);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/?registration=consumer");
  assert.ok(response.headers.getSetCookie().some(value => value.startsWith("__Host-safaqat_google_registration=")));
  assert.equal(sql.prepare("SELECT verified_subject FROM subscriber_google_flow WHERE verified_email = ?").get("demo@example.test").verified_subject,
    "google-subject");
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber").get().count, 0);
  assert.equal(database, env.DB);
});

test("adult and origin checks reject before starting Supabase Auth", async t => {
  const { env } = setup(t);
  const noAge = await handleSupabaseGoogleAuth(new Request(`${route}/start?role=consumer`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.8", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=0",
  }), env, { clock: () => now });
  assert.equal(noAge.status, 403);
  const wrongOrigin = await handleSupabaseGoogleAuth(new Request(`${route}/start?role=consumer`, {
    method: "POST", headers: { Origin: "https://attacker.example", "CF-Connecting-IP": "192.0.2.8", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1",
  }), env, { clock: () => now });
  assert.equal(wrongOrigin.status, 403);
});

test("browse-only sign-in works with enrollment disabled and creates no subscriber record", async t => {
  const { sql, env } = setup(t);
  env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED = "false";
  env.GOOGLE_PENDING_ENROLLMENT_ENABLED = "false";
  env.ACCOUNTS_ENABLED = "false";
  const noAgeConfirmation = await handleSupabaseGoogleAuth(new Request(`${route}/browse/start`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.9", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=0",
  }), env, { clock: () => now });
  assert.equal(noAgeConfirmation.status, 403);
  const started = await handleSupabaseGoogleAuth(new Request(`${route}/browse/start`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.9", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1&return_to=%2Fmarketplace%2Forders%2F",
  }), env, { clock: () => now });
  assert.equal(started.status, 303);
  const authorize = new URL(started.headers.get("Location"));
  assert.equal(authorize.searchParams.get("provider"), "google");
  assert.equal(authorize.searchParams.get("redirect_to"), origin);
  assert.equal(sql.prepare("SELECT draft_role FROM subscriber_google_flow").get().draft_role, null);
  assert.match(started.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_google_return=")),
    /Secure; HttpOnly; SameSite=Lax; Max-Age=600/);

  const flowCookie = cookie(started, "__Host-safaqat_google_flow=");
  const returnCookie = cookie(started, "__Host-safaqat_google_return=");
  const callback = await handleSupabaseGoogleAuth(new Request(`${route}/callback?code=demo-browse-code`, {
    headers: { Cookie: flowCookie + "; " + returnCookie },
  }), env, { clock: () => now, fetcher: async url => {
    assert.equal(url, `${project}/auth/v1/token?grant_type=pkce`);
    return Response.json({
      access_token: "demo-provider-access-token-0123456789",
      expires_in: 3600,
      user: {
        id: "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0", email: "browse@example.test",
        email_confirmed_at: new Date(now * 1000).toISOString(),
        app_metadata: { provider: "google" },
        identities: [{ provider: "google", id: "google-id", identity_data: { sub: "google-subject" } }],
      },
    });
  } });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("Location"), "/marketplace/orders/");
  const sessionCookie = cookie(callback, "__Host-safaqat_demo_google_session=");
  assert.match(callback.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_demo_google_session=")),
    /Secure; HttpOnly; SameSite=Lax; Max-Age=3600/);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber").get().count, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber_google_flow").get().count, 0);
  assert.ok(callback.headers.getSetCookie().some(value => value.startsWith("__Host-safaqat_google_return=") && value.includes("Max-Age=0")));

  const status = await handleSupabaseGoogleAuth(new Request(`${route}/browse/status`, {
    headers: { Cookie: sessionCookie },
  }), env, { clock: () => now, fetcher: async (url, init) => {
    assert.equal(url, `${project}/auth/v1/user`);
    assert.match(init.headers.Authorization, /^Bearer /);
    return Response.json({
      id: "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0", email: "browse@example.test",
      email_confirmed_at: new Date(now * 1000).toISOString(), app_metadata: { provider: "google" },
      identities: [{ provider: "google", id: "google-id" }],
    });
  } });
  assert.deepEqual(await status.json(), { state: "signed_in", email: "browse@example.test" });
});

test("browse sign-in rejects an external return target and falls back to the marketplace", async t => {
  const { env } = setup(t);
  const started = await handleSupabaseGoogleAuth(new Request(`${route}/browse/start`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.9", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1&return_to=https%3A%2F%2Fevil.example%2F",
  }), env, { clock: () => now });
  assert.equal(started.status, 303);
  assert.match(started.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_google_return=")),
    /%2Fmarketplace%2F/);
});

test("browse session restores on repeated route checks, clears on sign-out, and permits a new sign-in", async t => {
  const { env } = setup(t);
  const startBrowse = async () => handleSupabaseGoogleAuth(new Request(`${route}/browse/start`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.12", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1&return_to=%2Fmarketplace%2Faccount%2F",
  }), env, { clock: () => now });
  const issueSession = async started => handleSupabaseGoogleAuth(new Request(`${route}/callback?code=synthetic-route-test-code`, {
    headers: { Cookie: [cookie(started, "__Host-safaqat_google_flow="), cookie(started, "__Host-safaqat_google_return=")].join("; ") },
  }), env, { clock: () => now, fetcher: async () => Response.json({
    access_token: "session-token-for-route-restoration-test",
    expires_in: 1800,
    user: {
      id: "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0", email: "route-test@example.test",
      email_confirmed_at: new Date(now * 1000).toISOString(), app_metadata: { provider: "google" },
      identities: [{ provider: "google", id: "google-id" }],
    },
  }) });
  const verifyCookie = async sessionCookie => {
    const response = await handleSupabaseGoogleAuth(new Request(`${route}/browse/status`, {
      headers: { Cookie: sessionCookie },
    }), env, { clock: () => now, fetcher: async (url, init) => {
      assert.equal(url, `${project}/auth/v1/user`);
      assert.ok(init.headers.Authorization.startsWith("Bearer "));
      return Response.json({
        id: "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0", email: "route-test@example.test",
        email_confirmed_at: new Date(now * 1000).toISOString(), app_metadata: { provider: "google" },
        identities: [{ provider: "google", id: "google-id" }],
      });
    } });
    assert.deepEqual(await response.json(), { state: "signed_in", email: "route-test@example.test" });
  };

  const firstStart = await startBrowse();
  const firstCallback = await issueSession(firstStart);
  assert.equal(firstCallback.headers.get("Location"), "/marketplace/account/");
  const sessionCookie = cookie(firstCallback, "__Host-safaqat_demo_google_session=");
  const sessionAttributes = firstCallback.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_demo_google_session="));
  assert.match(sessionAttributes, /Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=1800/);

  // Each call models the provider rechecking after navigation, refresh, or a fresh PWA launch.
  await verifyCookie(sessionCookie);
  await verifyCookie(sessionCookie);
  await verifyCookie(sessionCookie);

  const signedOut = await handleSupabaseGoogleAuth(new Request(`${route}/browse/logout`, {
    method: "POST", headers: { Origin: origin, Cookie: sessionCookie },
  }), env, { clock: () => now, fetcher: async () => new Response(null, { status: 204 }) });
  const clearedCookie = cookie(signedOut, "__Host-safaqat_demo_google_session=");
  assert.equal(signedOut.status, 303);
  assert.match(signedOut.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_demo_google_session=")), /Max-Age=0/);
  const afterLogout = await handleSupabaseGoogleAuth(new Request(`${route}/browse/status`, {
    headers: { Cookie: clearedCookie },
  }), env, { clock: () => now, fetcher: async () => assert.fail("signed-out status must not call Supabase") });
  assert.deepEqual(await afterLogout.json(), { state: "signed_out" });

  const secondStart = await startBrowse();
  const secondCallback = await issueSession(secondStart);
  await verifyCookie(cookie(secondCallback, "__Host-safaqat_demo_google_session="));
});

test("verified Supabase session continues into the selected role without a second OAuth round trip", async t => {
  const { sql, env } = setup(t);
  env.GMAIL_APP_PASSWORD = "synthetic-gmail-app-password";
  env.PHONE_EMAIL_CODE_HMAC_SECRET = "12".repeat(32);
  const sessionToken = "A".repeat(64);
  let authChecks = 0;
  const response = await handleSupabaseGoogleAuth(new Request(`${route}/enrollment/start?role=supplier`, {
    method: "POST",
    headers: {
      Origin: origin, "CF-Connecting-IP": "192.0.2.44", "Content-Type": "application/x-www-form-urlencoded",
      Cookie: `__Host-safaqat_demo_google_session=${sessionToken}`,
    },
    body: "adult=1",
  }), env, { clock: () => now, fetcher: async url => {
    authChecks++;
    assert.equal(url, `${project}/auth/v1/user`);
    return Response.json({
      id: "97b0eefe-4f11-4fc8-85d7-a9c473ea91f0", email: "supplier@example.test",
      email_confirmed_at: new Date(now * 1000).toISOString(), app_metadata: { provider: "google" },
      identities: [{ provider: "google", id: "google-id", identity_data: { sub: "google-subject" } }],
    });
  } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/?registration=supplier");
  assert.equal(authChecks, 1);
  assert.ok(response.headers.getSetCookie().some(value => value.startsWith("__Host-safaqat_google_registration=")));
  const flow = sql.prepare("SELECT verified_subject, verified_email, draft_role, nonce, auth_method FROM subscriber_google_flow WHERE verified_subject = ?").get("google-subject");
  assert.equal(flow.verified_subject, "google-subject");
  assert.equal(flow.verified_email, "supplier@example.test");
  assert.equal(flow.draft_role, "supplier");
  assert.equal(flow.auth_method, "google");
  assert.match(flow.nonce, /^adult_/);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM subscriber").get().count, 0);
  const registrationCookie = response.headers.getSetCookie().find(value => value.startsWith("__Host-safaqat_google_registration="));
  const status = await handleGoogleEnrollmentStatus(new Request(`${origin}/api/auth/google/status`, {
    headers: { Origin: origin, Cookie: registrationCookie.split(";")[0] },
  }), env, { clock: () => now });
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), {
    state: "pending_enrollment", email: "supplier@example.test", expiresAt: now + 1800,
    expiresIn: 1800, role: "supplier",
  });
});

test("Supabase enrollment handoff rejects missing age confirmation and disabled prerequisites", async t => {
  const { env } = setup(t);
  env.GMAIL_APP_PASSWORD = "synthetic-gmail-app-password";
  env.PHONE_EMAIL_CODE_HMAC_SECRET = "12".repeat(32);
  const request = body => new Request(`${route}/enrollment/start?role=consumer`, {
    method: "POST", headers: {
      Origin: origin, "CF-Connecting-IP": "192.0.2.45", "Content-Type": "application/x-www-form-urlencoded",
      Cookie: `__Host-safaqat_demo_google_session=${"A".repeat(64)}`,
    }, body,
  });
  const noAge = await handleSupabaseGoogleAuth(request("adult=0"), env, { clock: () => now });
  assert.equal(noAge.status, 303);
  assert.equal(noAge.headers.get("Location"), "/?registration=consumer&enrollment_error=adult_confirmation_required");
  env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED = "false";
  const disabled = await handleSupabaseGoogleAuth(request("adult=1"), env, { clock: () => now });
  assert.equal(disabled.status, 303);
  assert.equal(disabled.headers.get("Location"), "/?registration=consumer&enrollment_error=enrollment_disabled");
});

test("browse callback reports a safe PKCE exchange stage code", async t => {
  const { env } = setup(t);
  const started = await handleSupabaseGoogleAuth(new Request(`${route}/browse/start`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.10", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1",
  }), env, { clock: () => now });
  const diagnostics = [];
  const warn = console.warn;
  console.warn = (...args) => diagnostics.push(args);
  let callback;
  try {
    callback = await handleSupabaseGoogleAuth(new Request(`${route}/callback?code=demo-browse-code`, {
      headers: { Cookie: cookie(started, "__Host-safaqat_google_flow=") },
    }), env, { clock: () => now, fetcher: async () => Response.json({
      code: "bad_code_verifier", msg: "sensitive provider detail must not be logged",
    }, { status: 400 }) });
  } finally {
    console.warn = warn;
  }
  assert.equal(callback.status, 303);
  assert.equal(new URL(callback.headers.get("Location"), origin).searchParams.get("reason"), "supabase_exchange");
  assert.ok(callback.headers.getSetCookie().some(value => value.startsWith("__Host-safaqat_google_flow=") && value.includes("Max-Age=0")));
  assert.deepEqual(diagnostics.find(([event]) => event === "safaqat_demo_google_pkce_exchange_failed"), [
    "safaqat_demo_google_pkce_exchange_failed", {
      stage: "supabase_http_response", status: 400, providerCode: "bad_code_verifier",
    },
  ]);
  assert.equal(JSON.stringify(diagnostics).includes("sensitive provider detail"), false);
});

test("browse callback classifies server-side Supabase transport failures without logging request data", async t => {
  const { env } = setup(t);
  const started = await handleSupabaseGoogleAuth(new Request(`${route}/browse/start`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.10", "Content-Type": "application/x-www-form-urlencoded" },
    body: "adult=1",
  }), env, { clock: () => now });
  const diagnostics = [];
  const warn = console.warn;
  const info = console.info;
  console.warn = (...args) => diagnostics.push(args);
  console.info = (...args) => diagnostics.push(args);
  let callback;
  try {
    callback = await handleSupabaseGoogleAuth(new Request(`${route}/callback?code=synthetic-auth-code`, {
      headers: { Cookie: cookie(started, "__Host-safaqat_google_flow=") },
    }), env, {
      clock: () => now,
      fetcher: async () => { throw Object.assign(new TypeError("fetch failed https://sensitive.example/path?code=authorization-code-value"), {
        cause: Object.assign(new Error("private cause"), { code: "EAI_AGAIN" }),
      }); },
    });
  } finally {
    console.warn = warn;
    console.info = info;
  }
  assert.equal(new URL(callback.headers.get("Location"), origin).searchParams.get("reason"), "supabase_exchange");
  assert.deepEqual(diagnostics.find(([event]) => event === "safaqat_demo_google_pkce_exchange_started"), [
    "safaqat_demo_google_pkce_exchange_started", {
      execution: "worker_server_fetch", method: "POST", target: "supabase_auth_token",
      verifierLength: 64, verifierValid: true,
    },
  ]);
  assert.deepEqual(diagnostics.find(([event]) => event === "safaqat_demo_google_pkce_exchange_failed"), [
    "safaqat_demo_google_pkce_exchange_failed", {
      stage: "worker_fetch_transport", reason: "transport", exceptionClass: "TypeError",
      transportClass: "dns", messageClass: "fetch_failed", causeClass: "Error", networkCode: "EAI_AGAIN",
      transportDetail: "fetch failed [url]",
    },
  ]);
  assert.equal(JSON.stringify(diagnostics).includes("private"), false);
  assert.equal(JSON.stringify(diagnostics).includes("sensitive.example"), false);
  assert.equal(JSON.stringify(diagnostics).includes("authorization-code-value"), false);
});
