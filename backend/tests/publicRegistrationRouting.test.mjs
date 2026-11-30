import assert from "node:assert/strict";
import test from "node:test";
import { withPublicRegistration } from "../cloud/publicRegistrationRouting.mjs";

test("public Pages preserves existing routes until every registration release gate is ready", async () => {
  const origin = "https://safaqat-59e.pages.dev";
  const db = {};
  const env = {
    APP_ORIGIN: origin, DB: db, GOOGLE_PUBLIC_REGISTRATION_ENABLED: "true",
    GOOGLE_PENDING_ENROLLMENT_ENABLED: "true", GOOGLE_AUTH_ENABLED: "true",
    GOOGLE_REGISTRATION_SUBMISSION_ENABLED: "true",
    GOOGLE_REGISTRATION_POLICY_VERSIONS: JSON.stringify({ terms: "v1", privacy: "v1", commission: "v1", sales: "v1", delivery: "v1" }),
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "synthetic-client-secret",
    GMAIL_CLIENT_ID: "test", GMAIL_CLIENT_SECRET: "test", GMAIL_REFRESH_TOKEN: "test",
    PHONE_EMAIL_CODE_HMAC_SECRET: "12".repeat(32),
  };
  const wrapped = withPublicRegistration({ fetch: () => new Response("existing") });
  const request = path => new Request(origin + path);
  for (const missing of ["GOOGLE_PUBLIC_REGISTRATION_ENABLED", "GOOGLE_PENDING_ENROLLMENT_ENABLED",
    "GOOGLE_REGISTRATION_SUBMISSION_ENABLED", "GOOGLE_REGISTRATION_POLICY_VERSIONS",
    "GOOGLE_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN", "DB"]) {
    assert.equal(await (await wrapped.fetch(request("/api/auth/google/config"), { ...env, [missing]: undefined })).text(), "existing");
  }
  assert.deepEqual(await (await wrapped.fetch(request("/api/auth/google/config"), env)).json(), { enrollmentEnabled: true });
  assert.equal((await wrapped.fetch(request("/api/registration/complete"), env)).status, 401);
  assert.equal(await (await wrapped.fetch(request("/marketplace/"), env)).text(), "existing");
});
