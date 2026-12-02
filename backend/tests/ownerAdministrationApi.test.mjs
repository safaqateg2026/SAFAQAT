import assert from "node:assert/strict";
import test from "node:test";
import { handleOwnerAdministration, readStorageMetrics } from "../ownerAdministrationApi.mjs";
import { readOperationalLearning } from "../operationalLearning.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

const origin = "https://safaqat-testing.pages.dev";
const now = 2082758400;
const sessionToken = "ab".repeat(32);
const adminId = "000000";

async function fixture(t, { rotationRequired = 0, storage, testFixturesEnabled = false } = {}) {
  const { database, sql } = databaseForTest(t);
  const tokenDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionToken)));
  const digest = Array.from(tokenDigest, value => value.toString(16).padStart(2, "0")).join("");
  sql.prepare(`INSERT INTO administrator_owner
    (administrator_id, membership_number, email, email_verified_at, mfa_secret_ciphertext,
      mfa_secret_iv, mfa_secret_salt, mfa_last_step, smtp_test_enabled, smtp_test_expires_at, created_at)
    VALUES ('000000', '000000', 'safaqat.eg2026@gmail.com', ?, ?, ?, ?, 1, 0, NULL, ?)`)
    .run(now, "a".repeat(64), "b".repeat(24), "c".repeat(32), now);
  sql.prepare(`INSERT INTO administrator_owner_mfa_state(administrator_id, rotation_required, rotated_at)
    VALUES ('000000', ?, ?)`).run(rotationRequired, rotationRequired === 0 ? now : null);
  sql.prepare(`INSERT INTO administrator_owner_session(token_digest, administrator_id, issued_at, mfa_verified_at, expires_at)
    VALUES (?, '000000', ?, ?, ?)`)
    .run(digest, now, now, now + 3600);
  for (const permission of ["subscriber_search", "identity_search", "archive_read", "support_write", "account_suspend"]) {
    sql.prepare("INSERT INTO administrator_permission(administrator_id, permission) VALUES ('000000', ?)").run(permission);
  }
  sql.prepare(`INSERT INTO subscriber
    (id, role, phone, email, full_name, birth_date, governorate_code, district_code, address, latitude, longitude, created_at)
    VALUES ('real-subscriber-private', 'consumer', '+201012345678', 'private@example.test', 'Private Real Person',
      '1984-02-03', 'gov', 'district', 'private address', NULL, NULL, ?)`)
    .run(now);

  const env = {
    APP_ORIGIN: origin, DB: database, PRIVATE_BUCKET: storage,
    GMAIL_APP_PASSWORD: "secret-test-binding-not-for-output",
    PENDING_REGISTRATION_ENABLED: "false", ACCOUNTS_ENABLED: "false", ORDERS_ENABLED: "false",
    PAYMENTS_ENABLED: "false", DELIVERY_ENABLED: "false", SMS_REGISTRATION_ENABLED: "false",
    WHATSAPP_WEBHOOK_ENABLED: "false", FINANCIAL_SERVICES_ENABLED: "false", GOOGLE_AUTH_ENABLED: "false",
    OWNER_TEST_FIXTURES_ENABLED: testFixturesEnabled ? "true" : "false",
  };
  const call = (path, { method = "GET", body, cookie = true, requestOrigin = origin } = {}) => {
    const request = new Request(origin + path, {
      method,
      headers: {
        ...(requestOrigin && { Origin: requestOrigin }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(cookie && { Cookie: `__Host-safaqat_owner_session=${sessionToken}` }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return handleOwnerAdministration(request, env, { clock: () => now });
  };
  return { database, sql, env, call, digest };
}

test("owner administration requires the authenticated, MFA-rotated owner session", async t => {
  const locked = await fixture(t, { rotationRequired: 1 });
  assert.equal((await locked.call("/api/owner/admin/statistics", { cookie: false })).status, 401);
  assert.equal((await locked.call("/api/owner/admin/statistics", { requestOrigin: "https://attacker.example" })).status, 403);
  assert.equal((await locked.call("/api/owner/admin/statistics")).status, 403);

  const active = await fixture(t);
  assert.equal((await active.call("/api/owner/admin/statistics")).status, 200);
});

test("synthetic subscriber fixture endpoint is disabled by default, including direct writes", async t => {
  const { call, sql } = await fixture(t);
  assert.equal((await call("/api/owner/admin/test-subscribers")).status, 404);
  assert.equal((await call("/api/owner/admin/test-subscribers", { method: "POST", body: { role: "factory" } })).status, 404);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM owner_admin_test_subscriber_fixture").get().count, 0);
});

test("synthetic subscriber fixtures remain disabled for the production origin even if the flag is misconfigured", async t => {
  const { database, env, sql } = await fixture(t, { testFixturesEnabled: true });
  const productionOrigin = "https://safaqat-59e.pages.dev";
  env.APP_ORIGIN = productionOrigin;
  const response = await handleOwnerAdministration(new Request(`${productionOrigin}/api/owner/admin/test-subscribers`, {
    headers: { Origin: productionOrigin, Cookie: `__Host-safaqat_owner_session=${sessionToken}` },
  }), env, { clock: () => now });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "owner_test_fixtures_disabled" });
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM owner_admin_test_subscriber_fixture").get().count, 0);
});

test("DEMO subscriber administration reads and changes only isolated synthetic fixtures", async t => {
  const { call, sql } = await fixture(t, { testFixturesEnabled: true });
  const response = await call("/api/owner/admin/test-subscribers");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.isolatedTestDataOnly, true);
  assert.equal(data.subscribers.length, 0);
  assert.equal(JSON.stringify(data).includes("real-subscriber-private"), false);
  assert.equal(JSON.stringify(data).includes("Private Real Person"), false);
  assert.equal(JSON.stringify(data).includes("private@example.test"), false);

  const created = await call("/api/owner/admin/test-subscribers", { method: "POST", body: { role: "factory" } });
  assert.equal(created.status, 201);
  const synthetic = (await created.json()).subscriber;
  assert.match(synthetic.id, /^fixture-/);
  assert.equal("email" in synthetic, false);
  assert.equal("phone" in synthetic, false);
  const paused = await call(`/api/owner/admin/test-subscribers/${synthetic.id}`, { method: "PATCH", body: { state: "suspended" } });
  assert.equal(paused.status, 200);
  assert.equal((await paused.json()).subscriber.state, "suspended");
  assert.equal((await (await call("/api/owner/admin/test-subscribers")).json()).subscribers.length, 1);
  assert.equal(sql.prepare("SELECT state FROM subscriber WHERE id='real-subscriber-private'").get().state, "incomplete");
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_admin_event WHERE entity_type='test_subscriber'").get().count, 4);
});

test("owner permissions can be reviewed and changed with server audit", async t => {
  const { call, sql } = await fixture(t);
  const listed = await call("/api/owner/admin/permissions");
  assert.equal(listed.status, 200);
  const body = await listed.json();
  assert.equal(body.roles[0].role, "owner");
  assert.equal(body.roles[0].grants.length, 5);
  assert.match(body.note, /Only the owner account/);
  const changed = await call("/api/owner/admin/permissions", { method: "POST", body: { permission: "archive_read", granted: false } });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).roles[0].grants.find(item => item.permission === "archive_read").granted, false);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_admin_event WHERE action='permission_revoked'").get().count, 1);
  assert.equal((await call("/api/owner/admin/permissions", { method: "POST", body: { permission: "unknown", granted: true } })).status, 400);
});

test("technical statistics and security views expose no subscriber rows or session tokens", async t => {
  const { call, sql, digest } = await fixture(t);
  const statsResponse = await call("/api/owner/admin/statistics");
  const stats = await statsResponse.json();
  assert.equal(stats.database.status, "healthy");
  assert.equal(stats.database.foreignKeyViolations, 0);
  assert.equal(stats.privacy.subscriberRowsRead, false);
  assert.equal("subscriberCount" in stats, false);

  const sessions = await (await call("/api/owner/admin/sessions")).json();
  assert.equal(sessions.sessions.length, 1);
  assert.equal(sessions.sessions[0].current, true);
  assert.equal(JSON.stringify(sessions).includes(digest), false);
  sql.prepare(`INSERT INTO administrator_owner_session(token_digest, administrator_id, issued_at, mfa_verified_at, expires_at)
    VALUES (?, '000000', ?, ?, ?)`)
    .run("de".repeat(32), now - 10, now - 10, now + 500);
  const revoked = await call("/api/owner/admin/sessions/revoke-others", { method: "POST", body: {} });
  assert.equal((await revoked.json()).revokedCount, 1);
  assert.equal(sql.prepare("SELECT revoked_at FROM administrator_owner_session WHERE token_digest=?").get("de".repeat(32)).revoked_at, now);

  const audit = await (await call("/api/owner/admin/security")).json();
  assert.ok(audit.events.length >= 4);
  assert.equal(JSON.stringify(audit).includes("Private Real Person"), false);
});

test("operational learning aggregates recurring SMTP failures and stores owner feedback idempotently", async t => {
  const { database, call, sql } = await fixture(t);
  const day = Math.floor(now / 86400) * 86400;
  const attempt = sql.prepare(`INSERT INTO administrator_owner_bootstrap_delivery_attempt
    (delivery_id, bootstrap_id, requested_at, completed_at, outcome, failure_stage)
    VALUES (lower(hex(randomblob(16))), '000000', ?, ?, 'failed', 'smtp_delivery')`);
  attempt.run(day - 2 * 86400 + 100, day - 2 * 86400 + 120);
  attempt.run(day - 86400 + 100, day - 86400 + 120);
  attempt.run(day - 86400 + 200, day - 86400 + 220);

  const statsResponse = await call("/api/owner/admin/statistics");
  assert.equal(statsResponse.status, 200);
  const stats = await statsResponse.json();
  assert.deepEqual(stats.operationalLearning.recommendations.map(item => item.recommendationKey), ["review_smtp_delivery"]);
  assert.equal(stats.operationalLearning.recommendations[0].evidenceCount, 3);
  assert.equal(stats.privacy.subscriberRowsRead, false);
  assert.equal(JSON.stringify(stats).includes("Private Real Person"), false);
  assert.equal(JSON.stringify(stats).includes("private@example.test"), false);
  assert.equal(JSON.stringify(stats).includes("+201012345678"), false);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM owner_operational_learning_day WHERE signal_key='smtp_delivery'").get().count, 2);

  const item = stats.operationalLearning.recommendations[0];
  const body = { feedbackId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), signalKey: item.signalKey,
    recommendationKey: item.recommendationKey, windowStart: item.windowStart, windowEnd: item.windowEnd, outcome: "improved" };
  const record = await call("/api/owner/admin/operations-learning/feedback", { method: "POST", body });
  assert.equal(record.status, 201);
  const retry = await call("/api/owner/admin/operations-learning/feedback", { method: "POST", body });
  assert.equal(retry.status, 200);
  const duplicate = await call("/api/owner/admin/operations-learning/feedback", { method: "POST", body: { ...body, feedbackId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() } });
  assert.equal(duplicate.status, 409);
  const conflict = await call("/api/owner/admin/operations-learning/feedback", { method: "POST", body: { ...body, feedbackId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), outcome: "regressed" } });
  assert.equal(conflict.status, 409);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM owner_operational_learning_feedback").get().count, 1);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM pragma_foreign_key_check").get().count, 0);
  assert.equal((await call("/api/owner/admin/operations-learning/feedback", { method: "POST", cookie: false, body })).status, 401);
  assert.equal((await call("/api/owner/admin/operations-learning/feedback", { method: "POST", requestOrigin: "https://attacker.example", body })).status, 403);
  await readOperationalLearning(database, { now: now + 100 * 86400, liveDatabase: { status: "healthy", foreignKeyViolations: 0, queryLatencyMs: 2 } });
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM owner_operational_learning_feedback").get().count, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM pragma_foreign_key_check").get().count, 0);
});

test("read-only settings omit secret values and report disabled commerce gates", async t => {
  const { call } = await fixture(t);
  const response = await call("/api/owner/admin/settings");
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.services.orders, false);
  assert.equal(data.services.payments, false);
  assert.equal(data.services.delivery, false);
  assert.equal(data.services.sms, false);
  assert.equal(data.services.whatsapp, false);
  assert.equal(data.services.financial, false);
  assert.equal(data.bindings.smtpSecretConfigured, true);
  assert.equal(JSON.stringify(data).includes("secret-test-binding-not-for-output"), false);
});

test("private catalog supports company, category, product updates and archive without publishing", async t => {
  const { call, sql } = await fixture(t);
  const companyResponse = await call("/api/owner/admin/catalog/companies", { method: "POST", body: { name: "Fictional Test Company" } });
  const categoryResponse = await call("/api/owner/admin/catalog/categories", { method: "POST", body: { name: "Test Category" } });
  assert.equal(companyResponse.status, 201);
  assert.equal(categoryResponse.status, 201);
  let company = (await companyResponse.json()).item;
  let category = (await categoryResponse.json()).item;
  company = (await (await call(`/api/owner/admin/catalog/companies/${company.id}`, {
    method: "PATCH", body: { name: "Updated Fictional Company" },
  })).json()).item;
  category = (await (await call(`/api/owner/admin/catalog/categories/${category.id}`, {
    method: "PATCH", body: { name: "Updated Test Category" },
  })).json()).item;
  const productResponse = await call("/api/owner/admin/catalog/products", { method: "POST", body: {
    name: "Test Product", description: "Private fixture", unitLabel: "box", companyId: company.id, categoryId: category.id,
  } });
  assert.equal(productResponse.status, 201);
  const product = (await productResponse.json()).item;
  assert.equal(product.state, "draft");
  const update = await call(`/api/owner/admin/catalog/products/${product.id}`, { method: "PATCH", body: {
    name: "Updated Test Product", description: "Still private", unitLabel: "case", companyId: company.id, categoryId: category.id,
  } });
  assert.equal(update.status, 200);
  assert.equal((await update.json()).item.name, "Updated Test Product");
  const archive = await call(`/api/owner/admin/catalog/products/${product.id}/archive`, { method: "POST", body: {} });
  assert.equal((await archive.json()).item.state, "archived");
  assert.equal((await call(`/api/owner/admin/catalog/companies/${company.id}/archive`, { method: "POST", body: {} })).status, 200);
  assert.equal((await call(`/api/owner/admin/catalog/categories/${category.id}/archive`, { method: "POST", body: {} })).status, 200);
  const catalog = await (await call("/api/owner/admin/catalog")).json();
  assert.equal(catalog.publication, "private_drafts_only");
  assert.equal(catalog.products[0].state, "archived");
  assert.equal(catalog.companies[0].state, "archived");
  assert.equal(catalog.categories[0].state, "archived");
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM commerce_order").get().count, 0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_admin_event WHERE action LIKE 'product_%'").get().count, 3);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_admin_event WHERE action LIKE 'company_%'").get().count, 3);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM administrator_owner_admin_event WHERE action LIKE 'category_%'").get().count, 3);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(), []);
});

test("storage metrics are exact only after a complete listing", async () => {
  assert.deepEqual(await readStorageMetrics(null), { status: "unavailable", reason: "binding_unavailable" });
  const verified = await readStorageMetrics({ list: async ({ cursor }) => cursor
    ? { objects: [{ size: 25 }], truncated: false }
    : { objects: [{ size: 100 }], truncated: true, cursor: "page-2" } });
  assert.deepEqual(verified, { status: "verified", objects: 2, bytes: 125, pages: 2 });
  const incomplete = await readStorageMetrics({ list: async () => ({ objects: [{ size: 25 }], truncated: true, cursor: "next" }) }, { maxPages: 1 });
  assert.deepEqual(incomplete, { status: "unavailable", reason: "measurement_incomplete" });
});
