import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { handleNativeAuthentication } from "../nativeAuthentication.mjs";

class D1Memory {
  constructor(database) { this.database = database; }
  prepare(sql) {
    let values = [];
    const database = this.database;
    return {
      sql,
      get values() { return values; },
      bind(...args) { values = args; return this; },
      first() { return database.prepare(sql).get(...values) ?? null; },
      all() { return { results: database.prepare(sql).all(...values) }; },
      run() { const result = database.prepare(sql).run(...values); return { success: true, meta: { changes: Number(result.changes) } }; },
    };
  }
  batch(statements) {
    this.database.exec("BEGIN");
    try {
      const results = statements.map(statement => {
        const sql = statement.sql;
        const query = this.database.prepare(sql);
        const values = statement.values;
        if (/\bRETURNING\b/i.test(sql)) return { results: query.all(...values) };
        const result = query.run(...values);
        return { success: true, meta: { changes: Number(result.changes) } };
      });
      this.database.exec("COMMIT");
      return results;
    } catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
}

function prepared(sql, database) {
  let values = [];
  return { sql, get values() { return values; }, bind(...args) { values = args; return this; }, database };
}

async function createDatabase(beforeNativeMigration) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  const migrationsDir = join(import.meta.dirname, "..", "migrations");
  const files = (await readdir(migrationsDir)).filter(name => name.endsWith(".sql")).sort();
  for (const file of files) {
    if (file === "0039_native_subscriber_auth.sql" && beforeNativeMigration) await beforeNativeMigration(sqlite);
    sqlite.exec(await readFile(join(migrationsDir, file), "utf8"));
  }
  return { sqlite, d1: new D1Memory(sqlite) };
}

const versions = {
  terms: "safaqat-native-account-terms-demo-draft-2026-12-05-v2",
  privacy: "safaqat-native-account-privacy-demo-draft-2026-12-05-v2",
};

test("native account lifecycle: confirmation, persistent session, recovery, logout, deletion", async () => {
  const { sqlite, d1 } = await createDatabase();
  const env = {
    APP_ORIGIN: "https://demo.example", DB: d1, AUTH_HMAC_SECRET: "a".repeat(64),
    PHONE_EMAIL_CODE_HMAC_SECRET: "b".repeat(64), GMAIL_APP_PASSWORD: "x".repeat(20),
    NATIVE_AUTH_ENABLED: "true", NATIVE_AUTH_REGISTRATION_ENABLED: "true",
    NATIVE_AUTH_POLICY_VERSIONS: JSON.stringify(versions),
  };
  let now = 1_800_000_000;
  const sent = [];
  const delivery = async (_env, message) => { sent.push(message); return true; };
  async function call(path, { method = "GET", body, cookie, query = "" } = {}) {
    const headers = new Headers({ Origin: env.APP_ORIGIN });
    if (body) headers.set("Content-Type", "application/json");
    if (cookie) headers.set("Cookie", cookie);
    const request = new Request(`${env.APP_ORIGIN}${path}${query}`, {
      method, headers, ...(body && { body: JSON.stringify(body) }),
    });
    return handleNativeAuthentication(request, env, { clock: () => now, delivery });
  }

  try {
    const config = await call("/api/auth/native/config");
    assert.equal(config.status, 200);
    assert.equal((await config.json()).registrationEnabled, true);
    const form = {
      nickname: "Synthetic Buyer", email: "synthetic.buyer@gmail.com", password: "correct-horse-44",
      confirmPassword: "correct-horse-44", role: "consumer", termsAccepted: true, privacyAcknowledged: true,
      ageEligible: true, termsVersion: versions.terms, privacyVersion: versions.privacy,
    };
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: form })).status, 202);
    assert.equal(sent[0].purpose, "confirm_email");
    const count = sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count;
    assert.equal(count, 1);
    const storedAccount = sqlite.prepare("SELECT nickname, preferred_role FROM subscriber_native_account WHERE email = ?1").get(form.email);
    assert.equal(storedAccount.nickname, "Synthetic Buyer");
    assert.equal(storedAccount.preferred_role, "consumer");
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: form })).status, 202);
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: form })).status, 202);
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: form })).status, 429);
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count, 1);
    const confirm = await call("/api/auth/native/confirm", { method: "POST", body: { token: sent.at(-1).token } });
    assert.equal(confirm.status, 200);
    assert.equal((await call("/api/auth/native/confirm", { method: "POST", body: { token: sent.at(-1).token } })).status, 410);
    const login = await call("/api/auth/native/login", { method: "POST", body: { email: form.email, password: form.password } });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("Set-Cookie").split(";")[0];
    assert.match(login.headers.get("Set-Cookie"), /HttpOnly/);
    assert.equal((await call("/api/auth/native/status", { cookie })).status, 200);
    now += 60;
    assert.equal((await call("/api/auth/native/status", { cookie })).status, 200); // same D1 session after simulated browser restart
    const recovery = await call("/api/auth/native/recovery", { method: "POST", body: { email: form.email } });
    assert.equal(recovery.status, 202);
    assert.equal(sent.at(-1).purpose, "password_reset");
    const resetToken = sent.at(-1).token;
    assert.equal((await call("/api/auth/native/challenge", { method: "POST", body: { token: resetToken } })).status, 200);
    const reset = await call("/api/auth/native/reset", { method: "POST", body: { token: resetToken, password: "new-strong-pass-45", confirmPassword: "new-strong-pass-45", termsAccepted: false, privacyAcknowledged: false, ageEligible: false } });
    assert.equal(reset.status, 200);
    assert.equal((await call("/api/auth/native/login", { method: "POST", body: { email: form.email, password: form.password } })).status, 401);
    const newLogin = await call("/api/auth/native/login", { method: "POST", body: { email: form.email, password: "new-strong-pass-45" } });
    assert.equal(newLogin.status, 200);
    const newCookie = newLogin.headers.get("Set-Cookie").split(";")[0];
    assert.equal((await call("/api/auth/native/logout", { method: "POST", cookie: newCookie })).status, 200);
    assert.equal((await call("/api/auth/native/status", { cookie: newCookie })).status, 200);
    assert.equal((await (await call("/api/auth/native/status", { cookie: newCookie })).json()).state, "signed_out");
    const deletionLogin = await call("/api/auth/native/login", { method: "POST", body: { email: form.email, password: "new-strong-pass-45" } });
    const deletionCookie = deletionLogin.headers.get("Set-Cookie").split(";")[0];
    assert.equal((await call("/api/auth/native/delete/request", { method: "POST", cookie: deletionCookie })).status, 202);
    assert.equal(sent.at(-1).purpose, "delete_account");
    const deleted = await call("/api/auth/native/delete/confirm", { method: "POST", body: { token: sent.at(-1).token } });
    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).state, "account_deleted");
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count, 0);
    assert.equal((await call("/api/auth/native/login", { method: "POST", body: { email: form.email, password: "new-strong-pass-45" } })).status, 401);
  } finally { sqlite.close(); }
});

test("registration refuses stale versions and cross-origin requests", async () => {
  const { sqlite, d1 } = await createDatabase();
  const env = {
    APP_ORIGIN: "https://demo.example", DB: d1, AUTH_HMAC_SECRET: "a".repeat(64),
    PHONE_EMAIL_CODE_HMAC_SECRET: "b".repeat(64), GMAIL_APP_PASSWORD: "x".repeat(20),
    NATIVE_AUTH_ENABLED: "true", NATIVE_AUTH_REGISTRATION_ENABLED: "true",
    NATIVE_AUTH_POLICY_VERSIONS: JSON.stringify(versions),
  };
  const body = { nickname: "Synthetic User", email: "test@gmail.com", password: "password-1234", confirmPassword: "password-1234", role: "consumer", termsAccepted: true, privacyAcknowledged: true, ageEligible: true, termsVersion: "old", privacyVersion: versions.privacy };
  try {
    const request = new Request("https://demo.example/api/auth/native/register", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await handleNativeAuthentication(request, env)).status, 403);
    const sameOrigin = new Request("https://demo.example/api/auth/native/register", { method: "POST", headers: { Origin: env.APP_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await handleNativeAuthentication(sameOrigin, env, { delivery: async () => true })).status, 400);
  } finally { sqlite.close(); }
});

test("DEMO customer registration is public when enabled and remains flag-controlled", async () => {
  const { sqlite, d1 } = await createDatabase();
  const now = 1_800_000_000;
  const env = {
    APP_ORIGIN: "https://safaqat-testing.pages.dev", DB: d1, AUTH_HMAC_SECRET: "a".repeat(64),
    PHONE_EMAIL_CODE_HMAC_SECRET: "b".repeat(64), GMAIL_APP_PASSWORD: "x".repeat(20),
    NATIVE_AUTH_ENABLED: "true", NATIVE_AUTH_REGISTRATION_ENABLED: "true",
    NATIVE_AUTH_POLICY_VERSIONS: JSON.stringify(versions),
  };
  const form = {
    nickname: "Public Test", email: "public.test@gmail.com", password: "test-password-123",
    confirmPassword: "test-password-123", role: "consumer", termsAccepted: true, privacyAcknowledged: true,
    ageEligible: true, termsVersion: versions.terms, privacyVersion: versions.privacy,
  };
  const call = (path, { method = "GET", body, enabled = true } = {}) => {
    const headers = new Headers({ Origin: env.APP_ORIGIN });
    if (body) headers.set("Content-Type", "application/json");
    return handleNativeAuthentication(new Request(`${env.APP_ORIGIN}${path}`, {
      method, headers, ...(body && { body: JSON.stringify(body) }),
    }), { ...env, NATIVE_AUTH_REGISTRATION_ENABLED: enabled ? "true" : "false" },
    { clock: () => now, delivery: async () => true });
  };

  try {
    assert.equal((await (await call("/api/auth/native/config")).json()).registrationEnabled, true);
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: form })).status, 202);
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count, 1);
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: { ...form, email: "public@example.test" } })).status, 400);
    for (const role of ["merchant", "supplier", "courier", "sales_representative", "factory"]) {
      const response = await call("/api/auth/native/register", { method: "POST", body: {
        ...form, nickname: `Public ${role}`, email: `public.${role}@gmail.com`, role,
      } });
      assert.equal(response.status, 202, `public signup should accept ${role}`);
    }
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: { ...form, email: "owner-role@gmail.com", role: "owner" } })).status, 400);
    assert.equal((await call("/api/auth/native/register", { method: "POST", body: { ...form, email: "old-field@gmail.com", fullName: "Unexpected", nickname: undefined } })).status, 400);
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count, 6);
    assert.equal((await (await call("/api/auth/native/config", { enabled: false })).json()).registrationEnabled, false);
    assert.equal((await call("/api/auth/native/register", {
      method: "POST", body: { ...form, email: "blocked@gmail.com" }, enabled: false,
    })).status, 503);
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count, 6);
  } finally { sqlite.close(); }
});

test("legacy verified membership migrates by mailbox proof without creating a duplicate", async () => {
  const { sqlite, d1 } = await createDatabase(database => {
    // Model a pre-existing, already verified row from the previous system;
    // the active system enforces unverified-at-insert through this trigger.
    database.exec("DROP TRIGGER subscriber_starts_incomplete");
    database.prepare(`INSERT INTO subscriber
      (id, role, state, phone, email, phone_verified_at, email_verified_at, full_name, birth_date,
       governorate_code, district_code, address, latitude, longitude, language, created_at)
      VALUES ('legacy-01', 'consumer', 'active', '+201234567890', 'legacy@example.test', 100, 100,
       'Legacy Member', '1990-01-01', 'C', 'D', 'Synthetic address', 30.0, 31.0, 'en', 100)`).run();
    database.prepare(`INSERT INTO subscriber_email_identity(subject, subscriber_id, email, verified_at)
      VALUES ('synthetic-legacy-subject', 'legacy-01', 'legacy@example.test', 100)`).run();
  });
  const env = {
    APP_ORIGIN: "https://demo.example", DB: d1, AUTH_HMAC_SECRET: "a".repeat(64),
    PHONE_EMAIL_CODE_HMAC_SECRET: "b".repeat(64), GMAIL_APP_PASSWORD: "x".repeat(20),
    NATIVE_AUTH_ENABLED: "true", NATIVE_AUTH_REGISTRATION_ENABLED: "true",
    NATIVE_AUTH_POLICY_VERSIONS: JSON.stringify(versions),
  };
  const sent = [];
  const delivery = async (_env, message) => { sent.push(message); return true; };
  const call = (path, body) => handleNativeAuthentication(new Request(`${env.APP_ORIGIN}${path}`, {
    method: "POST", headers: { Origin: env.APP_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body),
  }), env, { clock: () => 1_800_000_000, delivery });
  try {
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber_native_account").get().count, 1);
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber").get().count, 1);
    assert.equal((await call("/api/auth/native/recovery", { email: "legacy@example.test" })).status, 202);
    assert.equal(sent[0].purpose, "migration");
    const result = await call("/api/auth/native/reset", {
      token: sent[0].token, password: "migration-strong-pass", confirmPassword: "migration-strong-pass",
      termsAccepted: true, privacyAcknowledged: true, ageEligible: true,
    });
    assert.equal(result.status, 200);
    const login = await call("/api/auth/native/login", { email: "legacy@example.test", password: "migration-strong-pass" });
    assert.equal(login.status, 200);
    const statusRequest = new Request(`${env.APP_ORIGIN}/api/auth/native/status`, {
      headers: { Cookie: login.headers.get("Set-Cookie").split(";")[0] },
    });
    const status = await handleNativeAuthentication(statusRequest, env, { clock: () => 1_800_000_000, delivery });
    const account = await status.json();
    assert.equal(account.state, "member");
    assert.equal(account.role, "consumer");
    assert.equal(sqlite.prepare("SELECT count(*) AS count FROM subscriber").get().count, 1);
    assert.equal(sqlite.prepare("SELECT age_eligible FROM subscriber_native_account").get().age_eligible, 1);
    assert.equal(sqlite.prepare("SELECT nickname FROM subscriber_native_account").get().nickname, "Legacy Member");
  } finally { sqlite.close(); }
});
