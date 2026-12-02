import { findActiveOwnerSession, OWNER_EMAIL, readOwnerSessionCookie } from "./ownerAuthentication.mjs";
import { googleAuthConfigured } from "./googleAuthApi.mjs";
import { approvedVersions } from "./googleRegistrationSubmission.mjs";
import { phoneEmailDeliveryConfigured } from "./providers/phoneAuthorizationEmail.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { ownerTestFixturesEnabled } from "./ownerAdminEnvironment.mjs";
import { readOperationalLearning, recordOperationalLearningFeedback } from "./operationalLearning.mjs";

const permissions = [
  "subscriber_search", "identity_search", "archive_read", "support_write", "account_suspend",
];
const permissionLabels = {
  subscriber_search: "بحث المشتركين التجريبيين",
  identity_search: "البحث عن الهوية (مقيد)",
  archive_read: "قراءة الأرشيف (مقيدة)",
  support_write: "إدارة الدعم (مقيدة)",
  account_suspend: "إيقاف الحسابات (مقيد)",
};
const roles = new Set(["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"]);
const catalogRoutes = {
  companies: {
    table: "owner_admin_catalog_company", prefix: "catalog-company-",
    createAction: "company_create", updateAction: "company_update", archiveAction: "company_archive",
  },
  categories: {
    table: "owner_admin_catalog_category", prefix: "catalog-category-",
    createAction: "category_create", updateAction: "category_update", archiveAction: "category_archive",
  },
  products: {
    table: "owner_admin_catalog_product", prefix: "catalog-product-",
    createAction: "product_create", updateAction: "product_update", archiveAction: "product_archive",
  },
};
const catalogEntityTypes = { companies: "company", categories: "category", products: "product" };

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}

function eventStatement(database, actor, action, entityType, entityId, now) {
  return database.prepare(`INSERT INTO administrator_owner_admin_event
    (id, administrator_id, action, entity_type, entity_id, occurred_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6)`)
    .bind(crypto.randomUUID(), actor.administratorId, action, entityType, entityId, now);
}

async function auditRead(database, actor, action, entityType, now, entityId = null) {
  await eventStatement(database, actor, action, entityType, entityId, now).run();
}

async function auditedChange(database, actor, action, entityType, entityId, now, statement) {
  const [, changed] = await database.batch([
    eventStatement(database, actor, action, entityType, entityId, now),
    statement,
  ]);
  return changed.results ?? [];
}

async function readJsonBody(request, maximum = 4096) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  try {
    const bytes = await readBoundedBody(request, maximum);
    if (!bytes) return null;
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function safeText(value, maximum) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= maximum
    ? value.trim() : null;
}

async function authorize(request, env, clock) {
  const url = new URL(request.url);
  if (!env.DB || !env.APP_ORIGIN || url.protocol !== "https:" || url.origin !== env.APP_ORIGIN
    || url.search || (request.headers.has("Origin") && request.headers.get("Origin") !== env.APP_ORIGIN)) {
    return { response: json(403, { error: "origin_denied" }) };
  }
  if (request.method !== "GET" && request.headers.get("Origin") !== env.APP_ORIGIN) {
    return { response: json(403, { error: "origin_denied" }) };
  }
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) return { response: json(503, { error: "service_unavailable" }) };
  const actor = await findActiveOwnerSession(env.DB, readOwnerSessionCookie(request.headers.get("Cookie")), now);
  if (!actor || actor.administratorId !== "000000" || actor.email.toLowerCase() !== OWNER_EMAIL) {
    return { response: json(401, { error: "owner_mfa_session_required" }) };
  }
  if (actor.mfaRotationRequired !== 0 && actor.mfaRotationRequired !== false) {
    return { response: json(403, { error: "owner_mfa_rotation_required" }) };
  }
  return { actor, now, url };
}

async function listTestSubscribers(database, actor, now) {
  await auditRead(database, actor, "test_subscriber_list", "test_subscriber", now);
  const page = await database.prepare(`SELECT id, role, display_name AS displayName, state,
      created_at AS createdAt, updated_at AS updatedAt
    FROM owner_admin_test_subscriber_fixture ORDER BY created_at DESC, id LIMIT 100`).bind().all();
  return json(200, { isolatedTestDataOnly: true, subscribers: page.results });
}

async function createTestSubscriber(database, actor, request, now) {
  const body = await readJsonBody(request);
  if (!body || Object.keys(body).length !== 1 || !roles.has(body.role)) return json(400, { error: "invalid_request" });
  const id = `fixture-${crypto.randomUUID()}`;
  const roleLabel = body.role.replaceAll("_", " ");
  const displayName = `Synthetic ${roleLabel} fixture ${id.slice(-6)}`;
  const rows = await auditedChange(database, actor, "test_subscriber_create", "test_subscriber", id, now,
    database.prepare(`INSERT INTO owner_admin_test_subscriber_fixture
      (id, role, display_name, state, created_at, updated_at)
      VALUES (?1, ?2, ?3, 'active', ?4, ?4)
      RETURNING id, role, display_name AS displayName, state, created_at AS createdAt, updated_at AS updatedAt`)
      .bind(id, body.role, displayName, now));
  return rows.length ? json(201, { isolatedTestDataOnly: true, subscriber: rows[0] }) : json(409, { error: "fixture_unavailable" });
}

async function changeTestSubscriber(database, actor, request, id, now) {
  if (!/^fixture-[a-f0-9-]{36}$/.test(id)) return json(404, { error: "not_found" });
  const body = await readJsonBody(request);
  if (!body || Object.keys(body).length !== 1 || !["active", "suspended"].includes(body.state)) {
    return json(400, { error: "invalid_request" });
  }
  const rows = await auditedChange(database, actor, "test_subscriber_state_change", "test_subscriber", id, now,
    database.prepare(`UPDATE owner_admin_test_subscriber_fixture SET state = ?1, updated_at = ?2
      WHERE id = ?3 AND updated_at <= ?2 AND state <> ?1
      RETURNING id, role, display_name AS displayName, state, created_at AS createdAt, updated_at AS updatedAt`)
      .bind(body.state, now, id));
  return rows.length ? json(200, { isolatedTestDataOnly: true, subscriber: rows[0] }) : json(409, { error: "state_change_unavailable" });
}

async function readPermissions(database, actor, now) {
  await auditRead(database, actor, "permission_list", "permission", now);
  const current = await database.prepare(`SELECT permission FROM administrator_permission
    WHERE administrator_id = ?1`).bind(actor.administratorId).all();
  const granted = new Set((current.results ?? []).map(row => row.permission));
  return json(200, {
    roles: [{
      role: "owner", membershipNumber: actor.membershipNumber,
      grants: permissions.map(permission => ({ permission, label: permissionLabels[permission], granted: granted.has(permission) })),
    }],
    note: "Only the owner account exists in the current administrator identity model.",
  });
}

async function changePermission(database, actor, request, now) {
  const body = await readJsonBody(request);
  if (!body || Object.keys(body).length !== 2 || !permissions.includes(body.permission) || typeof body.granted !== "boolean") {
    return json(400, { error: "invalid_request" });
  }
  const action = body.granted ? "permission_granted" : "permission_revoked";
  const statement = body.granted
    ? database.prepare(`INSERT INTO administrator_permission(administrator_id, permission)
        VALUES (?1, ?2) ON CONFLICT(administrator_id, permission) DO NOTHING RETURNING permission`)
      .bind(actor.administratorId, body.permission)
    : database.prepare(`DELETE FROM administrator_permission WHERE administrator_id = ?1 AND permission = ?2
        RETURNING permission`).bind(actor.administratorId, body.permission);
  await auditedChange(database, actor, action, "permission", body.permission, now, statement);
  return readPermissions(database, actor, now);
}

async function readStatistics(database, actor, now) {
  await auditRead(database, actor, "statistics_read", "system", now);
  const started = performance.now();
  const ping = await database.prepare("SELECT 1 AS ok").bind().first();
  const tables = await database.prepare(`SELECT COUNT(*) AS count FROM sqlite_schema
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).bind().first();
  const foreignKeys = await database.prepare("SELECT COUNT(*) AS count FROM pragma_foreign_key_check").bind().first();
  const migrationTable = await database.prepare(`SELECT 1 AS available FROM sqlite_schema
    WHERE type = 'table' AND name = 'd1_migrations'`).bind().first();
  const migrationCount = migrationTable
    ? await database.prepare("SELECT COUNT(*) AS count FROM d1_migrations").bind().first()
    : null;
  const violations = Number(foreignKeys?.count);
  const databaseHealth = {
      status: ping?.ok === 1 && violations === 0 ? "healthy" : "degraded",
      tableCount: Number(tables?.count ?? 0),
      foreignKeyViolations: Number.isFinite(violations) ? violations : null,
      appliedMigrationCount: migrationCount ? Number(migrationCount.count) : null,
      queryLatencyMs: Math.max(0, Math.round(performance.now() - started)),
  };
  const operationalLearning = await readOperationalLearning(database, { now, liveDatabase: databaseHealth });
  return json(200, {
    database: databaseHealth,
    operationalLearning,
    privacy: { subscriberRowsRead: false, subscriberDataExposed: false },
  });
}

async function saveOperationalFeedback(database, actor, request, now) {
  const body = await readJsonBody(request, 2048);
  const result = await recordOperationalLearningFeedback(database, { actorId: actor.administratorId, body, now });
  return json(result.status, result.body);
}

async function readSecurity(database, actor, now) {
  await auditRead(database, actor, "security_logs_read", "system", now);
  const logs = await database.prepare(`SELECT id, action, result, occurred_at AS occurredAt
    FROM administrator_owner_audit_event WHERE administrator_id = ?1
    UNION ALL
    SELECT id, action, 'success' AS result, occurred_at AS occurredAt
    FROM administrator_owner_admin_event WHERE administrator_id = ?1
    ORDER BY occurredAt DESC LIMIT 100`).bind(actor.administratorId).all();
  return json(200, { events: logs.results });
}

async function listSessions(database, actor, now) {
  await auditRead(database, actor, "sessions_read", "session", now);
  const sessions = await database.prepare(`SELECT substr(token_digest, 1, 12) AS fingerprint,
      issued_at AS issuedAt, expires_at AS expiresAt, revoked_at AS revokedAt,
      CASE WHEN token_digest = ?2 THEN 1 ELSE 0 END AS current
    FROM administrator_owner_session WHERE administrator_id = ?1
    ORDER BY issued_at DESC LIMIT 50`).bind(actor.administratorId, actor.tokenDigest).all();
  return json(200, { sessions: sessions.results.map(row => ({ ...row, current: row.current === 1 })) });
}

async function revokeOtherSessions(database, actor, now) {
  const rows = await auditedChange(database, actor, "sessions_revoke_others", "session", null, now,
    database.prepare(`UPDATE administrator_owner_session SET revoked_at = ?1
      WHERE administrator_id = ?2 AND token_digest <> ?3 AND revoked_at IS NULL
      RETURNING token_digest`).bind(now, actor.administratorId, actor.tokenDigest));
  return json(200, { revokedCount: rows.length });
}

async function readSettings(database, actor, env, now) {
  await auditRead(database, actor, "settings_read", "system", now);
  const emailDeliveryReady = phoneEmailDeliveryConfigured(env);
  const directEmailReady = env.DIRECT_EMAIL_REGISTRATION_ENABLED === "true" &&
    env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED === "true" && Boolean(approvedVersions(env)) && emailDeliveryReady && Boolean(env.DB);
  const googleEnrollmentReady = Boolean(googleAuthConfigured(env)) &&
    env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true" && emailDeliveryReady;
  return json(200, {
    appOrigin: env.APP_ORIGIN,
    bindings: { database: Boolean(env.DB), privateStorage: Boolean(env.PRIVATE_BUCKET), smtpSecretConfigured: Boolean(env.GMAIL_APP_PASSWORD) },
    services: {
      publicEnrollment: directEmailReady || googleEnrollmentReady,
      directEmailRegistration: directEmailReady,
      googleEnrollment: googleEnrollmentReady,
      accounts: env.ACCOUNTS_ENABLED === "true",
      orders: env.ORDERS_ENABLED === "true",
      payments: env.PAYMENTS_ENABLED === "true",
      delivery: env.DELIVERY_ENABLED === "true",
      sms: env.SMS_REGISTRATION_ENABLED === "true",
      whatsapp: env.WHATSAPP_WEBHOOK_ENABLED === "true",
      financial: env.FINANCIAL_SERVICES_ENABLED === "true",
      googleAuth: env.GOOGLE_AUTH_ENABLED === "true",
    },
  });
}

export async function readStorageMetrics(bucket, { maxPages = 5 } = {}) {
  if (!bucket || typeof bucket.list !== "function") return { status: "unavailable", reason: "binding_unavailable" };
  try {
    let cursor;
    let pages = 0;
    let objects = 0;
    let bytes = 0;
    do {
      const page = await bucket.list({ limit: 1000, ...(cursor && { cursor }) });
      if (!Array.isArray(page.objects)) return { status: "unavailable", reason: "invalid_provider_response" };
      pages += 1;
      objects += page.objects.length;
      for (const object of page.objects) {
        if (!Number.isSafeInteger(object.size) || object.size < 0) return { status: "unavailable", reason: "invalid_provider_response" };
        bytes += object.size;
      }
      if (!Number.isSafeInteger(bytes) || !Number.isSafeInteger(objects)) return { status: "unavailable", reason: "metric_overflow" };
      if (!page.truncated) return { status: "verified", objects, bytes, pages };
      if (pages >= maxPages || typeof page.cursor !== "string" || !page.cursor) {
        return { status: "unavailable", reason: "measurement_incomplete" };
      }
      cursor = page.cursor;
    } while (true);
  } catch {
    return { status: "unavailable", reason: "provider_error" };
  }
}

async function readStorage(database, actor, env, now) {
  await auditRead(database, actor, "storage_read", "system", now);
  return json(200, { usage: await readStorageMetrics(env.PRIVATE_BUCKET) });
}

async function readCatalog(database, actor, now) {
  await auditRead(database, actor, "catalog_read", "system", now);
  const [companies, categories, products] = await Promise.all([
    database.prepare(`SELECT id, name, state, created_at AS createdAt, updated_at AS updatedAt
      FROM owner_admin_catalog_company ORDER BY updated_at DESC, id LIMIT 200`).bind().all(),
    database.prepare(`SELECT id, name, state, created_at AS createdAt, updated_at AS updatedAt
      FROM owner_admin_catalog_category ORDER BY updated_at DESC, id LIMIT 200`).bind().all(),
    database.prepare(`SELECT id, company_id AS companyId, category_id AS categoryId, name,
        description, unit_label AS unitLabel, state, created_at AS createdAt, updated_at AS updatedAt
      FROM owner_admin_catalog_product ORDER BY updated_at DESC, id LIMIT 200`).bind().all(),
  ]);
  return json(200, { publication: "private_drafts_only", companies: companies.results,
    categories: categories.results, products: products.results });
}

function validCatalogId(entity, id) {
  return id.startsWith(catalogRoutes[entity].prefix) && /^[a-z0-9-]{20,80}$/.test(id);
}

async function createCatalogItem(database, actor, entity, request, now) {
  const body = await readJsonBody(request);
  if (!body) return json(400, { error: "invalid_request" });
  const route = catalogRoutes[entity];
  const id = `${route.prefix}${crypto.randomUUID()}`;
  let statement;
  if (entity === "companies" || entity === "categories") {
    const name = safeText(body.name, 120);
    if (!name || Object.keys(body).length !== 1) return json(400, { error: "invalid_request" });
    statement = database.prepare(`INSERT INTO ${route.table}(id, name, state, created_at, updated_at)
      VALUES (?1, ?2, 'draft', ?3, ?3)
      RETURNING id, name, state, created_at AS createdAt, updated_at AS updatedAt`).bind(id, name, now);
  } else {
    const name = safeText(body.name, 160);
    const unitLabel = safeText(body.unitLabel, 40);
    const description = body.description === undefined ? "" : body.description;
    if (!name || !unitLabel || typeof description !== "string" || description.length > 1200
      || typeof body.companyId !== "string" || !validCatalogId("companies", body.companyId)
      || typeof body.categoryId !== "string" || !validCatalogId("categories", body.categoryId)
      || Object.keys(body).some(key => !["name", "unitLabel", "description", "companyId", "categoryId"].includes(key))) {
      return json(400, { error: "invalid_request" });
    }
    statement = database.prepare(`INSERT INTO ${route.table}
      (id, company_id, category_id, name, description, unit_label, state, created_at, updated_at)
      SELECT ?1, company.id, category.id, ?4, ?5, ?6, 'draft', ?7, ?7
      FROM owner_admin_catalog_company AS company JOIN owner_admin_catalog_category AS category
        ON company.id = ?2 AND category.id = ?3 AND company.state = 'draft' AND category.state = 'draft'
      RETURNING id, company_id AS companyId, category_id AS categoryId, name, description,
        unit_label AS unitLabel, state, created_at AS createdAt, updated_at AS updatedAt`)
      .bind(id, body.companyId, body.categoryId, name, description, unitLabel, now);
  }
  const rows = await auditedChange(database, actor, route.createAction, catalogEntityTypes[entity], id, now, statement);
  return rows.length ? json(201, { item: rows[0], publication: "private_drafts_only" }) : json(409, { error: "catalog_item_unavailable" });
}

async function updateCatalogItem(database, actor, entity, id, request, now) {
  const body = await readJsonBody(request);
  if (!body || !validCatalogId(entity, id)) return json(400, { error: "invalid_request" });
  const route = catalogRoutes[entity];
  let statement;
  if (entity === "companies" || entity === "categories") {
    const name = safeText(body.name, 120);
    if (!name || Object.keys(body).length !== 1) return json(400, { error: "invalid_request" });
    statement = database.prepare(`UPDATE ${route.table} SET name = ?1, updated_at = ?2
      WHERE id = ?3 AND state = 'draft' AND updated_at <= ?2
      RETURNING id, name, state, created_at AS createdAt, updated_at AS updatedAt`).bind(name, now, id);
  } else {
    const name = safeText(body.name, 160);
    const unitLabel = safeText(body.unitLabel, 40);
    const description = body.description;
    if (!name || !unitLabel || typeof description !== "string" || description.length > 1200
      || typeof body.companyId !== "string" || !validCatalogId("companies", body.companyId)
      || typeof body.categoryId !== "string" || !validCatalogId("categories", body.categoryId)
      || Object.keys(body).some(key => !["name", "unitLabel", "description", "companyId", "categoryId"].includes(key))) {
      return json(400, { error: "invalid_request" });
    }
    statement = database.prepare(`UPDATE owner_admin_catalog_product SET
        company_id = ?1, category_id = ?2, name = ?3, description = ?4, unit_label = ?5, updated_at = ?6
      WHERE id = ?7 AND state = 'draft' AND updated_at <= ?6
        AND EXISTS (SELECT 1 FROM owner_admin_catalog_company WHERE id = ?1 AND state = 'draft')
        AND EXISTS (SELECT 1 FROM owner_admin_catalog_category WHERE id = ?2 AND state = 'draft')
      RETURNING id, company_id AS companyId, category_id AS categoryId, name, description,
        unit_label AS unitLabel, state, created_at AS createdAt, updated_at AS updatedAt`)
      .bind(body.companyId, body.categoryId, name, description, unitLabel, now, id);
  }
  const rows = await auditedChange(database, actor, route.updateAction, catalogEntityTypes[entity], id, now, statement);
  return rows.length ? json(200, { item: rows[0], publication: "private_drafts_only" }) : json(409, { error: "update_unavailable" });
}

async function archiveCatalogItem(database, actor, entity, id, now) {
  if (!validCatalogId(entity, id)) return json(404, { error: "not_found" });
  const route = catalogRoutes[entity];
  const rows = await auditedChange(database, actor, route.archiveAction, catalogEntityTypes[entity], id, now,
    database.prepare(`UPDATE ${route.table} SET state = 'archived', updated_at = ?1
      WHERE id = ?2 AND state = 'draft' AND updated_at <= ?1 RETURNING id, state`).bind(now, id));
  return rows.length ? json(200, { item: rows[0], publication: "private_drafts_only" }) : json(409, { error: "archive_unavailable" });
}

export async function handleOwnerAdministration(request, env, { clock = () => Math.floor(Date.now() / 1000) } = {}) {
  try {
    const auth = await authorize(request, env, clock);
    if (auth.response) return auth.response;
    const { actor, now, url } = auth;
    const path = url.pathname;

    const fixtureMatch = path.match(/^\/api\/owner\/admin\/test-subscribers\/(fixture-[a-f0-9-]{36})$/);
    const isTestFixtureRoute = path === "/api/owner/admin/test-subscribers" || fixtureMatch;
    if (isTestFixtureRoute) {
      if (!ownerTestFixturesEnabled(env)) return json(404, { error: "owner_test_fixtures_disabled" });
      if (path === "/api/owner/admin/test-subscribers" && request.method === "GET") return listTestSubscribers(env.DB, actor, now);
      if (path === "/api/owner/admin/test-subscribers" && request.method === "POST") return createTestSubscriber(env.DB, actor, request, now);
      if (fixtureMatch && request.method === "PATCH") return changeTestSubscriber(env.DB, actor, request, fixtureMatch[1], now);
      return json(405, { error: "method_not_allowed" });
    }

    if (path === "/api/owner/admin/permissions" && request.method === "GET") return readPermissions(env.DB, actor, now);
    if (path === "/api/owner/admin/permissions" && request.method === "POST") return changePermission(env.DB, actor, request, now);
    if (path === "/api/owner/admin/statistics" && request.method === "GET") return readStatistics(env.DB, actor, now);
    if (path === "/api/owner/admin/operations-learning/feedback" && request.method === "POST") {
      return saveOperationalFeedback(env.DB, actor, request, now);
    }
    if (path === "/api/owner/admin/security" && request.method === "GET") return readSecurity(env.DB, actor, now);
    if (path === "/api/owner/admin/sessions" && request.method === "GET") return listSessions(env.DB, actor, now);
    if (path === "/api/owner/admin/sessions/revoke-others" && request.method === "POST") return revokeOtherSessions(env.DB, actor, now);
    if (path === "/api/owner/admin/settings" && request.method === "GET") return readSettings(env.DB, actor, env, now);
    if (path === "/api/owner/admin/storage" && request.method === "GET") return readStorage(env.DB, actor, env, now);

    if (path === "/api/owner/admin/catalog" && request.method === "GET") return readCatalog(env.DB, actor, now);
    const catalogMatch = path.match(/^\/api\/owner\/admin\/catalog\/(companies|categories|products)(?:\/([a-z0-9-]+)(?:\/(archive))?)?$/);
    if (catalogMatch) {
      const [, entity, id, archive] = catalogMatch;
      if (!id && request.method === "POST") return createCatalogItem(env.DB, actor, entity, request, now);
      if (id && !archive && request.method === "PATCH") return updateCatalogItem(env.DB, actor, entity, id, request, now);
      if (id && archive && request.method === "POST") return archiveCatalogItem(env.DB, actor, entity, id, now);
    }
    return json(404, { error: "not_found" });
  } catch {
    return json(503, { error: "service_unavailable" });
  }
}
