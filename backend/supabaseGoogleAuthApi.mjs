import { approvedVersions } from "./googleRegistrationSubmission.mjs";
import { completeGoogleCallback } from "./googleAuthApi.mjs";
import { reserveAuthAttempt } from "./authRateLimit.mjs";
import {
  adultRegistrationNoncePrefix, googleFlowCookie, googleRegistrationCookie,
  readGoogleFlowCookie,
} from "./googleRegistration.mjs";
import { createSessionSecret, digestSessionToken } from "./sessions.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { phoneEmailDeliveryConfigured } from "./providers/phoneAuthorizationEmail.mjs";

const prefix = "/api/auth/google";
const demoOrigin = "https://safaqat-testing.pages.dev";
const demoSupabaseUrl = "https://yeahyeyvzohofocpberr.supabase.co";
const sessionCookieName = "__Host-safaqat_demo_google_session";
const browseReturnCookieName = "__Host-safaqat_google_return";
const roles = new Set(["merchant", "supplier", "courier", "consumer", "sales_representative", "factory"]);
const encoder = new TextEncoder();
const callbackSeconds = 600;
const maxSessionSeconds = 3600;
const registrationRoles = new Set(["merchant", "supplier", "courier", "consumer", "sales_representative", "factory"]);

function response(status, { location, error, body, cookies = [] } = {}) {
  const headers = new Headers({
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  if (location) headers.set("Location", location);
  if (error || body) return Response.json(body ?? { error }, { status, headers });
  return new Response(null, { status, headers });
}

function canonicalSupabaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".supabase.co") && url.origin === value;
  } catch { return false; }
}

export function supabaseAuthConfigured(env) {
  return env.SUPABASE_AUTH_ENABLED === "true" && env.APP_ORIGIN === demoOrigin &&
    env.SUPABASE_URL === demoSupabaseUrl && canonicalSupabaseUrl(env.SUPABASE_URL) &&
    /^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? "") &&
    typeof env.AUTH_HMAC_SECRET === "string" && env.AUTH_HMAC_SECRET.length >= 32 &&
    Boolean(env.DB);
}

export function supabaseRegistrationConfigured(env) {
  return supabaseAuthConfigured(env) && env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true" &&
    env.ACCOUNTS_ENABLED === "true" && env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED === "true" &&
    Boolean(approvedVersions(env));
}

function failure(reason) {
  const allowed = new Set(["access_denied", "provider_denied", "supabase_exchange", "identity_invalid",
    "flow_state", "flow_cookie_missing", "flow_lookup_failed", "flow_expired"]);
  console.warn("safaqat_demo_google_auth_failure", { reason: allowed.has(reason) ? reason : "provider_denied" });
  return response(303, { location: "/?google=failed&reason=" + (allowed.has(reason) ? reason : "provider_denied"),
    cookies: [googleFlowCookie("", 0), googleRegistrationCookie("", 0), browseReturnCookie("", 0)] });
}

function enrollmentLocation(role, reason) {
  return `/?registration=${encodeURIComponent(role)}${reason ? `&enrollment_error=${encodeURIComponent(reason)}` : ""}`;
}

function safeBrowseReturnPath(value) {
  if (typeof value !== "string" || value.length > 512 || !value.startsWith("/")) return null;
  try {
    const target = new URL(value, demoOrigin);
    if (target.origin !== demoOrigin || target.hash || target.username || target.password ||
        !/^\/marketplace\/(?:orders|messages|account)\/?$/.test(target.pathname)) return null;
    return target.pathname + target.search;
  } catch { return null; }
}

function browseReturnCookie(path, maxAge) {
  const value = path ? encodeURIComponent(path) : "";
  return `${browseReturnCookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

function readBrowseReturnPath(request) {
  const entries = (request.headers.get("Cookie") ?? "").split(";")
    .map(entry => entry.trim()).filter(entry => entry.startsWith(browseReturnCookieName + "="));
  if (entries.length !== 1) return null;
  try { return safeBrowseReturnPath(decodeURIComponent(entries[0].slice(browseReturnCookieName.length + 1))); }
  catch { return null; }
}

async function sanitizedSupabaseError(response) {
  try {
    const body = await response.clone().json();
    for (const field of ["error_code", "code", "error"]) {
      const value = body?.[field];
      if (typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value)) return value;
    }
  } catch { /* Provider error bodies are optional and never logged verbatim. */ }
  return "unclassified";
}

function classifyFetchFailure(error) {
  const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : "";
  const message = typeof error?.message === "string" ? error.message.toLowerCase() : "";
  if (/^(eai_again|enotfound|dns_)/i.test(causeCode) || /name resolution|dns lookup/.test(message)) return "dns";
  if (/^(econnrefused|econnreset|ehostunreach|enetunreach)/i.test(causeCode) || /connection (refused|reset|closed)/.test(message)) return "connect";
  if (/^(etimedout|und_err_connect_timeout)/i.test(causeCode) || /timed? ?out/.test(message)) return "timeout";
  if (/^(cert_|err_tls|err_ssl)/i.test(causeCode) || /certificate|tls|ssl/.test(message)) return "tls";
  if (/redirect mode.*error|redirected response/.test(message)) return "redirect";
  if (/fetch failed|failed to fetch|network error/.test(message)) return "fetch_failed";
  return "unknown_transport";
}

function safeExceptionClass(error) {
  return ["TypeError", "AbortError", "Error"].includes(error?.name) ? error.name : "Other";
}

function safeMessageClass(error) {
  const message = typeof error?.message === "string" ? error.message.toLowerCase() : "";
  if (!message) return "empty";
  if (/redirect mode.*error|redirected response/.test(message)) return "redirect_rejected";
  if (/fetch failed|failed to fetch|network error/.test(message)) return "fetch_failed";
  if (/invalid url|unsupported protocol|invalid scheme/.test(message)) return "invalid_url";
  if (/dns|resolve|lookup/.test(message)) return "dns";
  if (/timed? ?out|timeout/.test(message)) return "timeout";
  if (/connection|socket/.test(message)) return "connection";
  if (/certificate|tls|ssl/.test(message)) return "tls";
  return "unclassified";
}

function safeTransportDetail(error) {
  let detail = typeof error?.message === "string" ? error.message : "";
  if (!detail) return "empty";
  detail = detail
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url]")
    .replace(/\b(?:bearer|basic)\s+[^\s,;]+/gi, "$1 [redacted]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]")
    .replace(/\b\d{8,}\b/g, "[redacted]")
    .replace(/\b[A-Za-z0-9._~-]{32,}\b/g, "[redacted]")
    .replace(/[^A-Za-z0-9_ .:/\[\]-]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 120);
  return detail || "empty";
}

async function start(request, env, now) {
  const url = new URL(request.url);
  if (request.method !== "POST" || request.headers.get("Origin") !== env.APP_ORIGIN) {
    return response(request.method === "POST" ? 403 : 405, { error: "origin_denied" });
  }
  const role = url.searchParams.get("role");
  if (url.searchParams.size !== 1 || !roles.has(role) || !supabaseRegistrationConfigured(env)) {
    return response(400, { error: "invalid_request" });
  }
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim();
  const bytes = contentType === "application/x-www-form-urlencoded" && await readBoundedBody(request, 64);
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" &&
      (!bytes || new TextDecoder().decode(bytes) !== "adult=1")) {
    return response(403, { error: "adult_confirmation_required" });
  }
  const ip = request.headers.get("CF-Connecting-IP");
  if (!/^[0-9a-f:.]{3,64}$/i.test(ip ?? "")) return response(503, { error: "service_unavailable" });
  const rateKey = await crypto.subtle.importKey("raw", encoder.encode(env.AUTH_HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", rateKey, encoder.encode(`supabase-auth-start:${ip}`)));
  const subjectDigest = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_issue", subjectDigest, now, windowSeconds: 60, limit: 10 })) {
    return response(429, { error: "rate_limited" });
  }

  const flow = await createSessionSecret();
  const verifier = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const nonce = (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" ? adultRegistrationNoncePrefix : "") +
    Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM subscriber_google_flow WHERE expires_at <= ?1").bind(now),
    env.DB.prepare(`INSERT INTO subscriber_google_flow
      (browser_digest, state_digest, nonce, verifier, expires_at, draft_role)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)`)
      .bind(flow.tokenDigest, flow.tokenDigest, nonce, verifier, now + callbackSeconds, role),
  ]);

  const authorize = new URL("/auth/v1/authorize", env.SUPABASE_URL);
  authorize.searchParams.set("provider", "google");
  authorize.searchParams.set("redirect_to", env.APP_ORIGIN);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "s256");
  return response(303, { location: authorize.href, cookies: [googleFlowCookie(flow.token, callbackSeconds)] });
}

async function browseStart(request, env, now) {
  const url = new URL(request.url);
  if (request.method !== "POST" || request.headers.get("Origin") !== env.APP_ORIGIN) {
    return response(request.method === "POST" ? 403 : 405, { error: "origin_denied" });
  }
  if (url.search || !supabaseAuthConfigured(env)) return response(503, { error: "google_signin_unavailable" });
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim();
  const bytes = contentType === "application/x-www-form-urlencoded" && await readBoundedBody(request, 1024);
  if (!bytes) return response(400, { error: "invalid_request" });
  const form = new URLSearchParams(new TextDecoder().decode(bytes));
  if ([...form.keys()].some(key => !["adult", "return_to"].includes(key)) ||
      form.getAll("adult").length > 1 || form.getAll("return_to").length > 1) {
    return response(400, { error: "invalid_request" });
  }
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && form.get("adult") !== "1") {
    return response(403, { error: "adult_confirmation_required" });
  }
  const returnPath = safeBrowseReturnPath(form.get("return_to")) ?? "/marketplace/";
  const ip = request.headers.get("CF-Connecting-IP");
  if (!/^[0-9a-f:.]{3,64}$/i.test(ip ?? "")) return response(503, { error: "service_unavailable" });
  const rateKey = await crypto.subtle.importKey("raw", encoder.encode(env.AUTH_HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", rateKey, encoder.encode(`supabase-browse-start:${ip}`)));
  const subjectDigest = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_issue", subjectDigest, now, windowSeconds: 60, limit: 10 })) {
    return response(429, { error: "rate_limited" });
  }

  const flow = await createSessionSecret();
  const verifier = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier)))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const flowMarker = "browse_" + Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM subscriber_google_flow WHERE expires_at <= ?1").bind(now),
    env.DB.prepare(`INSERT INTO subscriber_google_flow
      (browser_digest, state_digest, nonce, verifier, expires_at, draft_role)
      VALUES (?1, ?2, ?3, ?4, ?5, NULL)`)
      .bind(flow.tokenDigest, flow.tokenDigest, flowMarker, verifier, now + callbackSeconds),
  ]);

  const authorize = new URL("/auth/v1/authorize", env.SUPABASE_URL);
  authorize.searchParams.set("provider", "google");
  authorize.searchParams.set("redirect_to", env.APP_ORIGIN);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "s256");
  return response(303, { location: authorize.href, cookies: [
    googleFlowCookie(flow.token, callbackSeconds), browseReturnCookie(returnPath, callbackSeconds),
  ] });
}

function readSupabaseSession(request) {
  const matches = (request.headers.get("Cookie") ?? "").split(";")
    .map(entry => entry.trim()).filter(entry => entry.startsWith(sessionCookieName + "="));
  const token = matches.length === 1 ? matches[0].slice(sessionCookieName.length + 1) : "";
  return /^[A-Za-z0-9._~-]{32,8192}$/.test(token) ? token : null;
}

function sessionCookie(token, maxAge) {
  return `${sessionCookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

async function authenticatedUser(env, token, fetcher, traceReturn = false) {
  const result = await fetcher(`${env.SUPABASE_URL}/auth/v1/user`, {
    method: "GET", redirect: "error",
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!result.ok) {
    if (traceReturn) console.warn("safaqat_demo_google_session_rejected", { status: result.status });
    return null;
  }
  const user = await result.json();
  const identity = Array.isArray(user?.identities) ? user.identities.find(item => item?.provider === "google") : null;
  const subject = identity?.identity_data?.sub ?? identity?.id;
  if (user?.app_metadata?.provider !== "google" || !identity || typeof user.id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(user.id) || typeof user.email !== "string" ||
      !/^[^\s@]{1,254}@[A-Za-z0-9.-]{1,253}$/.test(user.email) ||
      typeof subject !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(subject) || !user.email_confirmed_at) {
    if (traceReturn) console.warn("safaqat_demo_google_session_rejected", { reason: "identity_invalid" });
    return null;
  }
  return { email: user.email.toLowerCase(), subject };
}

async function enrollmentStart(request, env, now, fetcher) {
  const url = new URL(request.url);
  const role = url.searchParams.get("role");
  if (request.method !== "POST" || request.headers.get("Origin") !== env.APP_ORIGIN) {
    return response(request.method === "POST" ? 403 : 405, { error: "origin_denied" });
  }
  if (url.searchParams.size !== 1 || !registrationRoles.has(role ?? "")) {
    return response(400, { error: "invalid_request" });
  }
  if (!supabaseRegistrationConfigured(env) || !phoneEmailDeliveryConfigured(env)) {
    return response(303, { location: enrollmentLocation(role, "enrollment_disabled") });
  }
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim();
  const bytes = contentType === "application/x-www-form-urlencoded" && await readBoundedBody(request, 64);
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" &&
      (!bytes || new TextDecoder().decode(bytes) !== "adult=1")) {
    return response(303, { location: enrollmentLocation(role, "adult_confirmation_required") });
  }
  if (bytes && new TextDecoder().decode(bytes) !== "adult=1") {
    return response(400, { error: "invalid_request" });
  }
  const token = readSupabaseSession(request);
  if (!token) return response(303, { location: enrollmentLocation(role, "google_session_required") });
  let user;
  try { user = await authenticatedUser(env, token, fetcher); }
  catch { return response(303, { location: enrollmentLocation(role, "google_status_unavailable") }); }
  if (!user) return response(303, { location: enrollmentLocation(role, "google_session_required") });

  const ip = request.headers.get("CF-Connecting-IP");
  if (!/^[0-9a-f:.]{3,64}$/i.test(ip ?? "")) {
    return response(303, { location: enrollmentLocation(role, "service_unavailable") });
  }
  const rateKey = await crypto.subtle.importKey("raw", encoder.encode(env.AUTH_HMAC_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", rateKey, encoder.encode(`supabase-enrollment-start:${ip}`)));
  const subjectDigest = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (!await reserveAuthAttempt(env.DB, { action: "challenge_issue", subjectDigest, now, windowSeconds: 60, limit: 5 })) {
    return response(303, { location: enrollmentLocation(role, "rate_limited") });
  }

  try {
    const linked = await env.DB.prepare(`
      SELECT registered.role FROM subscriber_google_identity AS identity
      LEFT JOIN subscriber_registered_role AS registered ON registered.subscriber_id = identity.subscriber_id
      WHERE identity.subject = ?1
    `).bind(user.subject).first();
    if (linked?.role && linked.role !== role) {
      return response(303, { location: enrollmentLocation(role, "role_already_linked") });
    }
    const state = await createSessionSecret();
    const nonce = (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" ? adultRegistrationNoncePrefix : "") +
      Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    const clear = googleFlowCookie("", 0);
    return await completeGoogleCallback(env, {
      subject: user.subject, email: user.email, state: state.token, nonce, role, verifiedAt: now,
      clear, failed: reason => response(303, { location: enrollmentLocation(role,
        reason === "account_unavailable" ? "account_unavailable" : "enrollment_unavailable") }),
    });
  } catch {
    return response(303, { location: enrollmentLocation(role, "enrollment_unavailable") });
  }
}

async function browseStatus(request, env, fetcher) {
  if (request.method !== "GET" || !supabaseAuthConfigured(env)) return response(404, { error: "not_found" });
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const traceReturn = request.headers.get("X-Safaqat-Auth-Return") === "1";
  if (url.search || url.origin !== env.APP_ORIGIN || (origin && origin !== env.APP_ORIGIN)) {
    return response(403, { error: "origin_denied" });
  }
  const token = readSupabaseSession(request);
  if (!token) {
    if (traceReturn) console.warn("safaqat_demo_google_session_missing_cookie");
    return response(200, { body: { state: "signed_out" }, cookies: [sessionCookie("", 0)] });
  }
  try {
    const user = await authenticatedUser(env, token, fetcher, traceReturn);
    if (!user) return response(200, { body: { state: "signed_out" }, cookies: [sessionCookie("", 0)] });
    return response(200, { body: { state: "signed_in", email: user.email } });
  } catch {
    if (traceReturn) console.warn("safaqat_demo_google_session_check_failed");
    return response(503, { error: "status_unavailable" });
  }
}

async function browseLogout(request, env, fetcher) {
  if (request.method !== "POST" || request.headers.get("Origin") !== env.APP_ORIGIN) {
    return response(request.method === "POST" ? 403 : 405, { error: "origin_denied" });
  }
  if (!supabaseAuthConfigured(env)) return response(404, { error: "not_found" });
  const token = readSupabaseSession(request);
  if (token) {
    try {
      await fetcher(`${env.SUPABASE_URL}/auth/v1/logout?scope=local`, {
        method: "POST", redirect: "error",
        headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
      });
    } catch { /* Clear the browser session even if provider revocation is unavailable. */ }
  }
  return response(303, { location: "/", cookies: [
    sessionCookie("", 0), googleFlowCookie("", 0), browseReturnCookie("", 0),
  ] });
}

async function callback(request, env, now, fetcher) {
  if (request.method !== "GET" || !supabaseAuthConfigured(env)) return response(404, { error: "not_found" });
  const url = new URL(request.url);
  if (url.origin !== env.APP_ORIGIN || url.searchParams.size > 2) {
    console.warn("safaqat_demo_google_callback_rejected", { reason: "callback_shape" });
    return response(400, { error: "invalid_callback" });
  }
  if (url.searchParams.has("error")) {
    const error = url.searchParams.get("error") === "access_denied" ? "access_denied" : "provider_denied";
    return failure(error);
  }
  const code = url.searchParams.get("code");
  if (!/^[A-Za-z0-9._~-]{1,4096}$/.test(code ?? "")) return failure("provider_denied");
  const flowToken = readGoogleFlowCookie(request);
  if (!flowToken) return failure("flow_cookie_missing");
  const flowDigest = await digestSessionToken(flowToken);
  let flow;
  try {
    flow = await env.DB.prepare(`DELETE FROM subscriber_google_flow
      WHERE browser_digest = ?1 AND state_digest = ?2 AND verifier IS NOT NULL AND expires_at > ?3
      RETURNING nonce, verifier, draft_role`).bind(flowDigest, flowDigest, now).first();
  } catch {
    console.warn("safaqat_demo_google_flow_lookup_failed");
    return failure("flow_lookup_failed");
  }
  if (!flow) return failure("flow_expired");

  const verifierValid = typeof flow.verifier === "string" && /^[A-Za-z0-9._~-]{43,128}$/.test(flow.verifier);
  if (!verifierValid) {
    console.warn("safaqat_demo_google_pkce_exchange_blocked", {
      stage: "verifier_validation", verifierLength: typeof flow.verifier === "string" ? flow.verifier.length : 0,
    });
    return failure("supabase_exchange");
  }

  const tokenUrl = new URL("/auth/v1/token", env.SUPABASE_URL);
  tokenUrl.searchParams.set("grant_type", "pkce");
  console.info("safaqat_demo_google_pkce_exchange_started", {
    execution: "worker_server_fetch", method: "POST", target: "supabase_auth_token",
    verifierLength: flow.verifier.length, verifierValid: true,
  });

  let tokenResponse;
  try {
    const result = await fetcher(tokenUrl.href, {
      method: "POST", redirect: "error",
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ auth_code: code, code_verifier: flow.verifier }),
    });
    if (!result.ok) {
      console.warn("safaqat_demo_google_pkce_exchange_failed", {
        stage: "supabase_http_response", status: result.status,
        providerCode: await sanitizedSupabaseError(result),
      });
      return failure("supabase_exchange");
    }
    tokenResponse = await result.json();
  } catch (error) {
    const networkCode = typeof error?.cause?.code === "string" &&
      /^(?:E[A-Z0-9_]{2,63}|UND_ERR_[A-Z0-9_]{2,63}|ERR_[A-Z0-9_]{2,63})$/.test(error.cause.code)
      ? error.cause.code : undefined;
    console.warn("safaqat_demo_google_pkce_exchange_failed", {
      stage: "worker_fetch_transport", reason: "transport",
      exceptionClass: safeExceptionClass(error), transportClass: classifyFetchFailure(error),
      messageClass: safeMessageClass(error), causeClass: safeExceptionClass(error?.cause),
      transportDetail: safeTransportDetail(error),
      ...(networkCode && { networkCode }),
    });
    return failure("supabase_exchange");
  }

  const user = tokenResponse?.user;
  const identity = Array.isArray(user?.identities)
    ? user.identities.find(item => item?.provider === "google") : null;
  const subject = identity?.identity_data?.sub ?? identity?.id;
  const email = typeof user?.email === "string" ? user.email.toLowerCase() : "";
  if (user?.app_metadata?.provider !== "google" || !identity || !/^[A-Za-z0-9_-]{1,255}$/.test(subject ?? "") ||
      !/^[^\s@]{1,254}@[A-Za-z0-9.-]{1,253}$/.test(email) || !user?.email_confirmed_at) {
    console.warn("safaqat_demo_google_callback_identity_rejected");
    return failure("identity_invalid");
  }

  if (flow.nonce?.startsWith("browse_")) {
    const expiresIn = Number.isSafeInteger(tokenResponse.expires_in)
      ? Math.min(tokenResponse.expires_in, maxSessionSeconds) : maxSessionSeconds;
    if (typeof tokenResponse.access_token !== "string" ||
        !/^[A-Za-z0-9._~-]{32,8192}$/.test(tokenResponse.access_token) || expiresIn < 1) {
      console.warn("safaqat_demo_google_session_token_rejected");
      return failure("identity_invalid");
    }
    const returnPath = readBrowseReturnPath(request) ?? "/marketplace/";
    return response(303, { location: returnPath, cookies: [
      googleFlowCookie("", 0), googleRegistrationCookie("", 0), browseReturnCookie("", 0),
      sessionCookie(tokenResponse.access_token, expiresIn),
    ] });
  }
  if (!supabaseRegistrationConfigured(env)) return failure("provider_denied");

  const clear = googleFlowCookie("", 0);
  return completeGoogleCallback(env, {
    subject, email, state: flowToken, nonce: flow.nonce, role: flow.draft_role,
    verifiedAt: now, clear, failed: failure,
  });
}

export async function handleSupabaseGoogleAuth(request, env, {
  fetcher = globalThis.fetch, clock = () => Math.floor(Date.now() / 1000),
} = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(prefix + "/")) return response(404, { error: "not_found" });
  const action = url.pathname.slice(prefix.length + 1);
  const now = clock();
  if (action === "browse/start") return browseStart(request, env, now);
  if (action === "browse/status") return browseStatus(request, env, fetcher);
  if (action === "browse/logout") return browseLogout(request, env, fetcher);
  if (action === "enrollment/start") return enrollmentStart(request, env, now, fetcher);
  if (action === "start") return start(request, env, now);
  if (action === "callback") return callback(request, env, now, fetcher);
  return response(404, { error: "not_found" });
}
