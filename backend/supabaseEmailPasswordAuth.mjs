import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";

const api = "/api/auth/supabase";
const cookieName = "__Host-safaqat_demo_session";
const roles = new Set(["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"]);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const sessionSeconds = 60 * 60 * 24 * 30;

function json(status, body, cookies = []) {
  const headers = new Headers({
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return Response.json(body, { status, headers });
}

function clearCookie() {
  return `${cookieName}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function canonicalOrigin(value) {
  try { const url = new URL(value); return url.protocol === "https:" && url.origin === value; }
  catch { return false; }
}

function configured(env) {
  return env.SUPABASE_EMAIL_AUTH_ENABLED === "true" && canonicalOrigin(env.APP_ORIGIN) &&
    env.APP_ORIGIN === "https://safaqat-testing.pages.dev" &&
    env.SUPABASE_URL === "https://yeahyeyvzohofocpberr.supabase.co" &&
    /^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? "") &&
    typeof env.AUTH_HMAC_SECRET === "string" && env.AUTH_HMAC_SECRET.length >= 32 && Boolean(env.DB);
}

function policyVersions(env) {
  try {
    const value = JSON.parse(env.SUPABASE_EMAIL_POLICY_VERSIONS ?? "");
    if (!value || typeof value !== "object" || Array.isArray(value) ||
      !["terms", "privacy"].every(key => typeof value[key] === "string" && /^[A-Za-z0-9._-]{1,100}$/.test(value[key]))) return null;
    return { terms: value.terms, privacy: value.privacy };
  } catch { return null; }
}

function registrationEnabled(env) {
  return configured(env) && env.SUPABASE_EMAIL_REGISTRATION_ENABLED === "true" && Boolean(policyVersions(env));
}

async function readBody(request, limit = 4096) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return null;
  try {
    const bytes = await readBoundedBody(request, limit);
    return bytes ? JSON.parse(decoder.decode(bytes)) : null;
  } catch { return null; }
}

function exactFields(input, fields) {
  return input && typeof input === "object" && !Array.isArray(input) &&
    Object.keys(input).length === fields.length && fields.every(field => Object.hasOwn(input, field));
}

function emailValue(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value.trim())
    ? value.trim().toLowerCase() : null;
}

function validNickname(value) {
  return typeof value === "string" && [...value.trim()].length >= 2 && [...value.trim()].length <= 40 &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function validPassword(value) {
  return typeof value === "string" && [...value].length >= 8 && [...value].length <= 128 &&
    !/[\u0000\u007f]/.test(value);
}

function safeIdentity(user) {
  const email = emailValue(user?.email);
  const id = user?.id;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) && email &&
    typeof user.email_confirmed_at === "string" && user.email_confirmed_at
    ? { id, email, preferredRole: roles.has(user?.user_metadata?.preferred_role) ? user.user_metadata.preferred_role : "consumer" } : null;
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  if (!/^[A-Za-z0-9_-]{24,8192}$/.test(value)) return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4));
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  } catch { return null; }
}

async function cookieKey(secret) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`safaqat-supabase-session-v1:${secret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function sessionCookie(env, session) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await cookieKey(env.AUTH_HMAC_SECRET);
  const data = encoder.encode(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token }));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(env.APP_ORIGIN) }, key, data));
  return `${cookieName}=${toBase64Url(new Uint8Array([...iv, ...encrypted]))}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${sessionSeconds}`;
}

async function readSession(request, env) {
  const values = (request.headers.get("Cookie") ?? "").split(";").map(value => value.trim())
    .filter(value => value.startsWith(cookieName + "="));
  if (values.length !== 1) return null;
  const bytes = fromBase64Url(values[0].slice(cookieName.length + 1));
  if (!bytes || bytes.length < 30) return null;
  try {
    const key = await cookieKey(env.AUTH_HMAC_SECRET);
    const decoded = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(env.APP_ORIGIN) }, key, bytes.slice(12));
    const session = JSON.parse(decoder.decode(decoded));
    return typeof session.access_token === "string" && typeof session.refresh_token === "string" &&
      session.access_token.length <= 8192 && session.refresh_token.length <= 4096 ? session : null;
  } catch { return null; }
}

async function supabaseRequest(env, path, { method = "GET", body, token, fetcher = fetch } = {}) {
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetcher(`${env.SUPABASE_URL}${path}`, {
    method, headers, ...(body !== undefined && { body: JSON.stringify(body) }), redirect: "error",
  });
}

async function providerReady(env, fetcher) {
  try {
    const response = await supabaseRequest(env, "/auth/v1/settings", { fetcher });
    if (!response.ok) return false;
    const settings = await consumeResult(response);
    return settings?.external?.email === true && settings?.disable_signup === false && settings?.mailer_autoconfirm === false;
  } catch { return false; }
}

async function consumeResult(response) {
  try { return await response.json(); } catch { return null; }
}

async function authAttempt(env, request, action, subject, now, limit) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  if (!/^[0-9a-f:.]{3,64}$/i.test(ip)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.AUTH_HMAC_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify([action, subject, ip])));
  const subjectDigest = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return reserveAuthAttempt(env.DB, { action, subjectDigest, now, windowSeconds: 3600, limit });
}

async function verifiedUser(env, accessToken, fetcher) {
  const response = await supabaseRequest(env, "/auth/v1/user", { token: accessToken, fetcher });
  if (!response.ok) return null;
  return safeIdentity(await consumeResult(response));
}

async function refreshSession(env, session, fetcher) {
  const response = await supabaseRequest(env, "/auth/v1/token?grant_type=refresh_token", {
    method: "POST", body: { refresh_token: session.refresh_token }, fetcher,
  });
  if (!response.ok) return null;
  const next = await consumeResult(response);
  return typeof next?.access_token === "string" && typeof next?.refresh_token === "string" ? next : null;
}

async function findMembership(database, identity) {
  const candidates = await database.prepare(`
    SELECT id, role, state, source_email FROM (
      SELECT s.id, COALESCE(r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END) AS role,
        s.state, s.email AS source_email
      FROM subscriber AS s LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
      WHERE lower(s.email) = ?1 AND s.email_verified_at IS NOT NULL
      UNION
      SELECT s.id, COALESCE(r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END), s.state, i.email
      FROM subscriber_email_identity AS i JOIN subscriber AS s ON s.id = i.subscriber_id
      LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
      WHERE lower(i.email) = ?1
      UNION
      SELECT s.id, COALESCE(g.account_role, r.role, CASE s.role WHEN 'retailer' THEN 'merchant' ELSE s.role END), s.state, g.email
      FROM subscriber_google_registration_submission AS g JOIN subscriber_google_identity AS i ON i.subject = g.subject
      JOIN subscriber AS s ON s.id = i.subscriber_id LEFT JOIN subscriber_registered_role AS r ON r.subscriber_id = s.id
      WHERE lower(g.email) = ?1
      UNION
      SELECT n.subscriber_id AS id, n.preferred_role AS role, s.state, n.email AS source_email
      FROM subscriber_native_account AS n JOIN subscriber AS s ON s.id = n.subscriber_id
      WHERE lower(n.email) = ?1 AND n.account_state = 'active'
    ) WHERE source_email IS NOT NULL GROUP BY id, role, state LIMIT 2
  `).bind(identity.email).all();
  if (candidates.results.length !== 1) return null;
  const member = candidates.results[0];
  if (!roles.has(member.role)) return null;
  return { subscriberId: member.id, role: member.role, state: member.state };
}

async function status(request, env, fetcher) {
  let session = await readSession(request, env);
  if (!session) return json(200, { state: "signed_out" });
  let user;
  try { user = await verifiedUser(env, session.access_token, fetcher); }
  catch { return json(503, { error: "auth_status_unavailable" }); }
  if (!user) {
    try { session = await refreshSession(env, session, fetcher); }
    catch { return json(503, { error: "auth_status_unavailable" }); }
    if (!session) return json(200, { state: "signed_out" }, [clearCookie()]);
    try { user = await verifiedUser(env, session.access_token, fetcher); }
    catch { return json(503, { error: "auth_status_unavailable" }); }
    if (!user) return json(200, { state: "signed_out" }, [clearCookie()]);
  }
  const member = await findMembership(env.DB, user);
  const cookies = await sessionCookie(env, session);
  return json(200, member?.state === "active"
    ? { state: "member", email: user.email, role: member.role }
    : { state: "account_only", email: user.email, preferredRole: user.preferredRole }, [cookies]);
}

export async function resolveSupabaseActor(request, env, { fetcher = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
  if (!configured(env)) return null;
  const session = await readSession(request, env);
  if (!session) return null;
  const user = await verifiedUser(env, session.access_token, fetcher);
  if (!user) return null;
  const member = await findMembership(env.DB, user);
  return {
    accountId: user.id, email: user.email, subscriberId: member?.subscriberId ?? null,
    preferredRole: user.preferredRole, accountState: "active", memberState: member?.state ?? null,
    memberRole: member?.role ?? null, expiresAt: now + sessionSeconds,
  };
}

export async function handleSupabaseEmailPasswordAuth(request, env, {
  clock = () => Math.floor(Date.now() / 1000), fetcher = fetch,
} = {}) {
  const url = new URL(request.url);
  if (url.origin !== env.APP_ORIGIN || url.protocol !== "https:" || !configured(env)) return json(503, { error: "auth_unavailable" });
  const path = url.pathname;
  if (!path.startsWith(api + "/") || url.search && ![`${api}/register`, `${api}/recovery`].includes(path)) return json(404, { error: "not_found" });
  if (path === `${api}/config`) {
    if (request.method !== "GET") return json(405, { error: "method_not_allowed" });
    const emailReady = await providerReady(env, fetcher);
    return json(200, { enabled: true, registrationEnabled: registrationEnabled(env) && emailReady, policyVersions: policyVersions(env) });
  }
  if (path === `${api}/status`) return request.method === "GET" ? status(request, env, fetcher) : json(405, { error: "method_not_allowed" });
  if (request.method !== "POST" || request.headers.get("Origin") !== env.APP_ORIGIN) return json(request.method === "POST" ? 403 : 405, { error: "origin_denied" });
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) return json(503, { error: "auth_unavailable" });

  if (path === `${api}/register`) {
    if (!registrationEnabled(env)) return json(503, { error: "registration_unavailable" });
    if (!await providerReady(env, fetcher)) return json(503, { error: "email_provider_unavailable" });
    const input = await readBody(request);
    if (!exactFields(input, ["nickname", "email", "password", "confirmPassword", "role", "termsAccepted", "ageEligible", "termsVersion", "privacyVersion"])) return json(400, { error: "invalid_registration" });
    const email = emailValue(input.email);
    const versions = policyVersions(env);
    if (!validNickname(input.nickname) || !email || !validPassword(input.password) || input.password !== input.confirmPassword ||
      !roles.has(input.role) || input.termsAccepted !== true || input.ageEligible !== true || !versions || input.termsVersion !== versions.terms || input.privacyVersion !== versions.privacy) return json(400, { error: "invalid_registration" });
    if (!await authAttempt(env, request, "challenge_issue", email, now, 4)) return json(429, { error: "try_later" });
    try {
      const redirect = new URL("/auth/confirm", env.APP_ORIGIN).href;
      const result = await supabaseRequest(env, `/auth/v1/signup?redirect_to=${encodeURIComponent(redirect)}`, {
        method: "POST", body: { email, password: input.password, data: { nickname: input.nickname.trim(), preferred_role: input.role } }, fetcher,
      });
      if (result.status === 429) return json(429, { error: "try_later" });
      if (!result.ok) {
        const failure = await consumeResult(result);
        const statusCode = result.status === 400 || result.status === 422 ? 202 : 503;
        console.warn("safaqat_supabase_signup_failed", { status: result.status, code: typeof failure?.code === "string" ? failure.code.slice(0, 64) : "unclassified" });
        return statusCode === 202 ? json(202, { state: "confirmation_if_eligible" }) : json(statusCode, { error: "signup_unavailable" });
      }
      const created = await consumeResult(result);
      const userId = created?.user?.id;
      if (typeof userId === "string" && /^[0-9a-f-]{36}$/i.test(userId)) {
        await env.DB.prepare(`INSERT INTO subscriber_supabase_policy_acceptance
          (id, supabase_user_id, terms_version, privacy_version, age_eligible, accepted_at)
          VALUES (?1, ?2, ?3, ?4, 1, ?5) ON CONFLICT(supabase_user_id, terms_version, privacy_version) DO NOTHING`)
          .bind(crypto.randomUUID(), userId, versions.terms, versions.privacy, now).run();
      }
      return json(202, { state: "confirmation_if_eligible" });
    } catch { return json(503, { error: "signup_unavailable" }); }
  }

  if (path === `${api}/resend-confirmation`) {
    if (!registrationEnabled(env)) return json(503, { error: "registration_unavailable" });
    const input = await readBody(request);
    if (!exactFields(input, ["email"])) return json(400, { error: "invalid_request" });
    const email = emailValue(input.email);
    if (!email) return json(202, { state: "confirmation_if_eligible" });
    if (!await authAttempt(env, request, "confirmation_resend", email, now, 3)) return json(429, { error: "try_later" });
    try {
      const redirect = new URL("/auth/confirm", env.APP_ORIGIN).href;
      const result = await supabaseRequest(env, `/auth/v1/resend?redirect_to=${encodeURIComponent(redirect)}`, {
        method: "POST", body: { type: "signup", email }, fetcher,
      });
      if ([200, 204, 400, 404, 422].includes(result.status)) return json(202, { state: "confirmation_if_eligible" });
      return json(result.status === 429 ? 429 : 503, { error: result.status === 429 ? "try_later" : "resend_unavailable" });
    } catch { return json(503, { error: "resend_unavailable" }); }
  }

  if (path === `${api}/login`) {
    const input = await readBody(request);
    if (!exactFields(input, ["email", "password"])) return json(400, { error: "invalid_request" });
    const email = emailValue(input.email);
    if (!email || !validPassword(input.password)) return json(401, { error: "invalid_credentials" });
    if (!await authAttempt(env, request, "challenge_verify", email, now, 10)) return json(429, { error: "try_later" });
    try {
      const result = await supabaseRequest(env, "/auth/v1/token?grant_type=password", {
        method: "POST", body: { email, password: input.password }, fetcher,
      });
      if (!result.ok) {
        if ([400, 401, 422].includes(result.status)) return json(401, { error: "invalid_credentials" });
        return json(503, { error: "login_unavailable" });
      }
      const session = await consumeResult(result);
      const identity = await verifiedUser(env, session?.access_token, fetcher);
      if (!identity || typeof session?.refresh_token !== "string") return json(401, { error: "email_confirmation_required" });
      return json(200, { state: "signed_in" }, [await sessionCookie(env, session)]);
    } catch { return json(503, { error: "login_unavailable" }); }
  }

  if (path === `${api}/recovery`) {
    const input = await readBody(request);
    if (!exactFields(input, ["email"])) return json(400, { error: "invalid_request" });
    const email = emailValue(input.email);
    if (!email) return json(200, { state: "instructions_if_account_exists" });
    if (!await authAttempt(env, request, "account_recovery", email, now, 3)) return json(429, { error: "try_later" });
    try {
      const redirect = new URL("/auth/reset", env.APP_ORIGIN).href;
      const result = await supabaseRequest(env, `/auth/v1/recover?redirect_to=${encodeURIComponent(redirect)}`, {
        method: "POST", body: { email }, fetcher,
      });
      if ([200, 204, 400, 404].includes(result.status)) return json(200, { state: "instructions_if_account_exists" });
      return json(result.status === 429 ? 429 : 503, { error: result.status === 429 ? "try_later" : "recovery_unavailable" });
    } catch { return json(503, { error: "recovery_unavailable" }); }
  }

  if (path === `${api}/session`) {
    const input = await readBody(request, 12_000);
    if (!exactFields(input, ["access_token", "refresh_token"]) || typeof input.access_token !== "string" ||
      input.access_token.length > 8192 || typeof input.refresh_token !== "string" || input.refresh_token.length > 4096) return json(400, { error: "invalid_session" }, [clearCookie()]);
    try {
      const identity = await verifiedUser(env, input.access_token, fetcher);
      if (!identity) return json(401, { error: "confirmation_invalid" }, [clearCookie()]);
      return json(200, { state: "confirmed" }, [await sessionCookie(env, input)]);
    } catch { return json(503, { error: "auth_unavailable" }); }
  }

  if (path === `${api}/verify`) {
    const input = await readBody(request, 2048);
    if (!exactFields(input, ["token_hash", "type"]) || typeof input.token_hash !== "string" ||
      !/^[A-Za-z0-9_-]{16,512}$/.test(input.token_hash) || !["signup", "email", "recovery"].includes(input.type)) {
      return json(400, { error: "invalid_confirmation" }, [clearCookie()]);
    }
    try {
      const result = await supabaseRequest(env, "/auth/v1/verify", {
        method: "POST", body: { token_hash: input.token_hash, type: input.type }, fetcher,
      });
      if (!result.ok) return json(401, { error: "confirmation_invalid" }, [clearCookie()]);
      const session = await consumeResult(result);
      const identity = await verifiedUser(env, session?.access_token, fetcher);
      if (!identity || typeof session?.refresh_token !== "string") return json(401, { error: "confirmation_invalid" }, [clearCookie()]);
      return json(200, { state: input.type === "recovery" ? "recovery_verified" : "email_confirmed" }, [await sessionCookie(env, session)]);
    } catch { return json(503, { error: "auth_unavailable" }); }
  }

  if (path === `${api}/reset`) {
    const input = await readBody(request);
    if (!exactFields(input, ["password", "confirmPassword"]) || !validPassword(input.password) || input.password !== input.confirmPassword) return json(400, { error: "invalid_reset" });
    const session = await readSession(request, env);
    if (!session) return json(401, { error: "recovery_invalid" }, [clearCookie()]);
    try {
      const identity = await verifiedUser(env, session.access_token, fetcher);
      if (!identity) return json(401, { error: "recovery_invalid" }, [clearCookie()]);
      const result = await supabaseRequest(env, "/auth/v1/user", { method: "PUT", token: session.access_token, body: { password: input.password }, fetcher });
      if (!result.ok) return json(result.status === 400 || result.status === 422 ? 400 : 503, { error: "password_update_failed" });
      return json(200, { state: "password_updated" }, [clearCookie()]);
    } catch { return json(503, { error: "password_update_failed" }); }
  }

  if (path === `${api}/logout`) {
    const session = await readSession(request, env);
    if (session) {
      try { await supabaseRequest(env, "/auth/v1/logout", { method: "POST", token: session.access_token, fetcher }); }
      catch { /* Clearing the local cookie remains fail-closed for this browser. */ }
    }
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store", "Set-Cookie": clearCookie() } });
  }

  if (path === `${api}/delete`) {
    const session = await readSession(request, env);
    if (!session) return json(401, { error: "authentication_required" }, [clearCookie()]);
    const input = await readBody(request);
    if (!exactFields(input, ["password"]) || !validPassword(input.password)) return json(400, { error: "invalid_request" });
    const secret = env.SUPABASE_SECRET_KEY;
    if (typeof secret !== "string" || !/^sb_secret_[A-Za-z0-9_-]{16,}$/.test(secret)) {
      return json(503, { error: "account_deletion_not_configured" });
    }
    try {
      const current = await verifiedUser(env, session.access_token, fetcher);
      if (!current || !await authAttempt(env, request, "account_deletion", current.email, now, 3)) {
        return json(current ? 429 : 401, { error: current ? "try_later" : "authentication_required" }, current ? [] : [clearCookie()]);
      }
      const reauth = await supabaseRequest(env, "/auth/v1/token?grant_type=password", {
        method: "POST", body: { email: current.email, password: input.password }, fetcher,
      });
      if (!reauth.ok) return json([400, 401, 422].includes(reauth.status) ? 401 : 503, { error: "reauthentication_failed" });
      const verified = await consumeResult(reauth);
      const identity = await verifiedUser(env, verified?.access_token, fetcher);
      if (!identity || identity.id !== current.id || identity.email !== current.email) return json(401, { error: "reauthentication_failed" });

      const deleted = await fetcher(`${env.SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(current.id)}`, {
        method: "DELETE", headers: { apikey: secret, Authorization: `Bearer ${secret}` }, redirect: "error",
      });
      if (![200, 204].includes(deleted.status)) {
        await consumeResult(deleted);
        return json(503, { error: "account_deletion_failed" });
      }
      try {
        await env.DB.prepare("DELETE FROM subscriber_supabase_policy_acceptance WHERE supabase_user_id = ?1").bind(current.id).run();
        return json(200, { state: "account_deleted" }, [clearCookie()]);
      } catch {
        console.warn("safaqat_auth_deletion_consent_cleanup_failed", { userId: current.id });
        return json(202, { state: "account_deleted_cleanup_pending" }, [clearCookie()]);
      }
    } catch {
      return json(503, { error: "account_deletion_failed" });
    }
  }

  return json(404, { error: "not_found" });
}

export { configured as supabaseEmailPasswordConfigured, registrationEnabled as supabaseEmailPasswordRegistrationEnabled };
