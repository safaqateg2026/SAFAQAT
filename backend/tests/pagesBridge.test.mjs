import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { databaseForTest } from "./sqliteAdapter.mjs";

import {
  onRequest
} from "../../app/functions/api/[[path]].js";

const origin = "https://safaqat-59e.pages.dev";

const env = {
  APP_ORIGIN: origin,
  ACCOUNTS_ENABLED: "false",
  PENDING_REGISTRATION_ENABLED: "false",
  WHATSAPP_WEBHOOK_ENABLED: "false"
};

async function call(path, options = {}) {
  return onRequest({
    request: new Request(`${origin}${path}`, options),
    env
  });
}

test("Pages bridge forwards API health requests", async () => {
  const response = await call("/api/health");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok"
  });

  assert.match(
    response.headers.get("Cache-Control"),
    /no-store/
  );
});

test("Pages bridge preserves disabled registration", async () => {
  const response = await call(
    "/api/registration/start",
    {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        phone: "+201000000001"
      })
    }
  );

  assert.equal(response.status, 503);
});

test("Pages bridge preserves disabled accounts", async () => {
  const response = await call("/api/account/profile");

  assert.equal(response.status, 503);
});

test("Pages bridge preserves disabled administration", async () => {
  const response = await call("/api/admin/subscribers");

  assert.equal(response.status, 503);
});

test("owner administration API requires an authenticated owner MFA session", async t => {
  const { database } = databaseForTest(t);
  const response = await onRequest({
    request: new Request(`${origin}/api/owner/admin/statistics`, {
      headers: { Origin: origin },
    }),
    env: { ...env, DB: database },
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "owner_mfa_session_required" });
  assert.match(response.headers.get("Cache-Control"), /no-store/);
});

test("Pages bridge preserves disabled WhatsApp webhook", async () => {
  const response = await call("/api/webhooks/whatsapp");

  assert.ok(response.status >= 400);
});

test("Pages bridge rejects cross-origin requests", async () => {
  const response = await call("/api/health", {
    headers: {
      Origin: "https://untrusted.invalid"
    }
  });

  assert.equal(response.status, 403);
});

test("Pages bridge rejects unknown API endpoints", async () => {
  const response = await call("/api/unknown");

  assert.equal(response.status, 404);
});

test("Pages functions do not intercept application assets", () => {
  const routes = JSON.parse(readFileSync(
    new URL(
      "../../app/public/_routes.json",
      import.meta.url
    ),
    "utf8"
  ));

  assert.deepEqual(routes.include, ["/api/*"]);
  assert.deepEqual(routes.exclude, []);
});

test("staging Pages routes Google start and callback on the canonical host", async t => {
  const config = readFileSync(new URL("../../app/wrangler.staging.toml", import.meta.url), "utf8");
  const stagingOrigin = "https://safaqat-testing.pages.dev";
  const { database } = databaseForTest(t);
  const stagingEnv = {
    ...Object.fromEntries([...config.matchAll(/^([A-Z_]+) = "([^"]+)"$/gm)]
      .map(([, key, value]) => [key, value])),
    DB: database,
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "synthetic-google-secret",
  };
  assert.equal(stagingEnv.APP_ORIGIN, stagingOrigin);
  assert.equal(stagingEnv.PENDING_REGISTRATION_ENABLED, "false");
  assert.equal(stagingEnv.GOOGLE_PENDING_ENROLLMENT_ENABLED, "true");

  const start = await onRequest({
    request: new Request(stagingOrigin + "/api/auth/google/start", {
      method: "POST",
      headers: { Origin: stagingOrigin, "CF-Connecting-IP": "192.0.2.10" },
    }),
    env: stagingEnv,
  });
  assert.equal(start.status, 303);
  const authorization = new URL(start.headers.get("Location"));
  const callbackUrl = stagingOrigin + "/api/auth/google/callback";
  assert.equal(authorization.origin, "https://accounts.google.com");
  assert.equal(authorization.searchParams.get("redirect_uri"), callbackUrl);

  const state = authorization.searchParams.get("state");
  const cookie = start.headers.getSetCookie()[0].split(";")[0];
  const callback = await onRequest({
    request: new Request(callbackUrl + "?error=access_denied&state=" + state, {
      headers: { Cookie: cookie },
    }),
    env: stagingEnv,
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("Location"), "/?google=failed&reason=access_denied");

  const status = await onRequest({
    request: new Request(stagingOrigin + "/api/auth/google/status"),
    env: stagingEnv,
  });
  assert.equal(status.status, 401);
  assert.deepEqual(await status.json(), { error: "google_verification_required", reason: "status_cookie" });

  const disabled = await onRequest({
    request: new Request(callbackUrl),
    env: { ...stagingEnv, GOOGLE_AUTH_ENABLED: "false" },
  });
  assert.equal(disabled.status, 503);
  assert.deepEqual(await disabled.json(), { error: "google_auth_disabled" });
});

test("production enrollment can be configured independently of account activation", async t => {
  const { database } = databaseForTest(t);
  const configured = {
    ...env, DB: database, GOOGLE_AUTH_ENABLED: "true", GOOGLE_PENDING_ENROLLMENT_ENABLED: "true",
    GOOGLE_CLIENT_ID: "production-test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "synthetic-production-secret",
    GMAIL_CLIENT_ID: "synthetic-mail-id", GMAIL_CLIENT_SECRET: "synthetic-mail-secret",
    GMAIL_REFRESH_TOKEN: "synthetic-refresh", GMAIL_APP_PASSWORD: "synthetic-app-password",
    PHONE_EMAIL_CODE_HMAC_SECRET: "01".repeat(32),
  };
  const request = (path, settings = configured, options) => onRequest({
    request: new Request(origin + path, options), env: settings,
  });
  assert.deepEqual(await (await request("/api/auth/google/config", { ...configured, GMAIL_APP_PASSWORD: "" })).json(),
    { enrollmentEnabled: false, directEmailEnabled: false });
  const capability = await request("/api/auth/google/config");
  assert.match(capability.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(await capability.json(), { enrollmentEnabled: true, directEmailEnabled: false });
  assert.equal((await request("/api/auth/google/status")).status, 401);
  assert.equal((await request("/api/auth/google/phone/status")).status, 401);
  assert.equal((await request("/api/account/profile")).status, 503);
  assert.equal((await request("/api/registration/complete")).status, 503);
  const start = await request("/api/auth/google/start", configured, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.5" },
  });
  assert.equal(start.status, 303);
  const authorization = new URL(start.headers.get("Location"));
  assert.equal(authorization.searchParams.get("redirect_uri"), origin + "/api/auth/google/callback");
  assert.match(start.headers.get("Set-Cookie"), /Secure/);
  assert.doesNotMatch(start.headers.get("Set-Cookie"), /Domain=/i);
});
