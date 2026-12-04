import { approvedVersions } from "./googleRegistrationSubmission.mjs";
import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { base64url, exchangeGoogleCode, GoogleEndpointError, verifyGoogleIdentity } from "./googleOidc.mjs";
import { adultRegistrationNoncePrefix, isAdultRegistrationNonce, googleFlowCookie, googleRegistrationCookie, readGoogleFlowCookie, readGoogleRegistrationCookie } from "./googleRegistration.mjs";
import { createSessionSecret, digestSessionToken, findActiveSession, issueVerifiedSession } from "./sessions.mjs";
import { readBoundedBody } from "./providers/webhookSecurity.mjs";
import { readSessionCookie, writeSessionCookie } from "./sessionCookie.mjs";

const root = "/api/auth/google";
const flowSeconds = 600;
const registrationSeconds = 1800;
const sessionSeconds = 3600;
const encoder = new TextEncoder();
const registrationRoles = new Set(["merchant", "supplier", "courier", "consumer", "sales_representative", "factory"]);
const validState = /^[a-f0-9]{64}$/;


function registrationLocation(role) {
  return "/?registration=" + role;
}

function response(status, { error, location, body, cookies = [] }) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  if (location) headers.set("Location", location);
  if (error || body) return Response.json(body ?? { error }, { status, headers });
  return new Response(null, { status, headers });
}

export function googleOAuthClientStatus(env) {
  const clientIdValid = /^[a-zA-Z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID ?? "");
  return {
    clientIdValid,
    clientIdMatches: clientIdValid && env.GOOGLE_CLIENT_ID === env.GOOGLE_EXPECTED_CLIENT_ID,
    clientSecretConfigured: typeof env.GOOGLE_CLIENT_SECRET === "string" && env.GOOGLE_CLIENT_SECRET.length >= 16,
  };
}

export function googleAuthConfigured(env) {
  const client = googleOAuthClientStatus(env);
  return (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION !== "true" || Boolean(approvedVersions(env))) &&
    env.GOOGLE_AUTH_ENABLED === "true" && (env.ACCOUNTS_ENABLED === "true" || env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true") && env.DB &&
    client.clientIdValid && client.clientSecretConfigured &&
    (env.GOOGLE_EXPECTED_CLIENT_ID === undefined || client.clientIdMatches);
}

function logGoogleFailure(env, code) {
  if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true") {
    console.warn("safaqat_google_oauth", code);
  }
}

async function start(request, env, now, redirectUri) {
  const url = new URL(request.url);
  if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
  if (request.headers.get("Origin") !== env.APP_ORIGIN) return response(403, { error: "origin_denied" });
  const role = url.searchParams.get("role");
  const mode = url.searchParams.get("mode");
  if (mode === "restart" && env.GOOGLE_ENROLLMENT_RESTART_ENABLED !== "true") {
    return response(404, { error: "not_found" });
  }
  const management = mode === "switch" || mode === "restart";
  if (url.search && (url.searchParams.size !== (management ? 2 : 1) || !registrationRoles.has(role) ||
      env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true")) {
    return response(400, { error: "invalid_request" });
  }
  const adultOnly = env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true";
  if (adultOnly && mode !== "restart") {
    const contentType = request.headers.get("Content-Type")?.split(";")[0].trim();
    const body = contentType === "application/x-www-form-urlencoded" && await readBoundedBody(request, 64);
    if (!body || new TextDecoder().decode(body) !== "adult=1") {
      return response(403, { error: "adult_confirmation_required" });
    }
  }
  const pending = !mode && role && await pendingProof(request, env, now);
  if (pending && (!adultOnly || isAdultRegistrationNonce(pending.nonce))) {
    if (pending.registration_role !== role) {
      await env.DB.batch([env.DB.prepare("UPDATE subscriber_google_flow SET draft_role = ?1 WHERE browser_digest = ?2 AND expires_at > ?3")
        .bind(role, pending.browser_digest, now)]);
    }
    return response(303, { location: registrationLocation(role) });
  }
  if (mode === "restart") {
    const token = readGoogleRegistrationCookie(request);
    const proof = token && await readGoogleProof(env.DB, token, now);
    if (!await isRestartTester(env, proof) || !await hasProofSession(request, env.DB, proof, now)) {
      return response(403, { error: "enrollment_restart_denied" });
    }
    await env.DB.batch([await deleteGoogleProof(env.DB, token)]);
    return response(303, { location: registrationLocation(role), cookies: [googleRegistrationCookie("", 0)] });
  }

  const ip = request.headers.get("CF-Connecting-IP");
  if (!/^[0-9a-f:.]{3,64}$/i.test(ip ?? "")) return response(503, { error: "service_unavailable" });
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.GOOGLE_CLIENT_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`google-start:${ip}`));
  const subjectDigest = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("");
  if (!await reserveAuthAttempt(env.DB, {
    action: "challenge_issue", subjectDigest, now, windowSeconds: 60, limit: 10,
  })) return response(429, { error: "rate_limited" });

  const { token, tokenDigest } = await createSessionSecret();
  const { token: state, tokenDigest: stateDigest } = await createSessionSecret();
  const nonce = (adultOnly ? adultRegistrationNoncePrefix : "") + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const switchAccount = mode === "switch";
  const proofToken = switchAccount ? readGoogleRegistrationCookie(request) : null;
  const invalidate = proofToken ? [await deleteGoogleProof(env.DB, proofToken)] : [];
  await env.DB.batch([
    ...invalidate,
    env.DB.prepare("DELETE FROM subscriber_google_flow WHERE expires_at <= ?1").bind(now),
    env.DB.prepare(`
      INSERT INTO subscriber_google_flow (browser_digest, state_digest, nonce, verifier, expires_at, draft_role)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    `).bind(tokenDigest, stateDigest, nonce, verifier, now + flowSeconds, role),
  ]);

  if (role) {
    return response(303, {
      location: root + "/authorize?state=" + state + (switchAccount ? "&select=1" : ""),
      cookies: [googleFlowCookie(token, flowSeconds, state), ...(switchAccount ? [googleRegistrationCookie("", 0)] : [])],
    });
  }
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
  return googleRedirect(env, redirectUri, { state, nonce, challenge }, [googleFlowCookie(token, flowSeconds)]);
}

function googleRedirect(env, redirectUri, { state, nonce, challenge, selectAccount }, cookies = []) {
  const location = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  location.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: "code",
    scope: "openid email", state, nonce, code_challenge: challenge, code_challenge_method: "S256",
    ...(selectAccount && { prompt: "select_account" }),
  }).toString();
  return response(303, { location: location.href, cookies });
}

async function authorize(request, env, now, redirectUri) {
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" });
  if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true") return response(404, { error: "not_found" });
  const params = new URL(request.url).searchParams;
  const state = params.get("state");
  const selectAccount = params.get("select") === "1";
  if (params.size !== (selectAccount ? 2 : 1) || params.getAll("state").length !== 1 || !validState.test(state ?? "")) {
    return response(400, { error: "invalid_request" });
  }
  const token = readGoogleFlowCookie(request, state);
  if (!token) {
    logGoogleFailure(env, "browser_cookie");
    return response(303, { location: "/?google=failed&reason=browser_cookie" });
  }
  const flow = await env.DB.prepare(`
    SELECT nonce, verifier FROM subscriber_google_flow
    WHERE browser_digest = ?1 AND state_digest = ?2 AND verifier IS NOT NULL AND expires_at > ?3
  `).bind(await digestSessionToken(token), await digestSessionToken(state), now).first();
  if (!flow) {
    logGoogleFailure(env, "flow_state");
    return response(303, { location: "/?google=failed&reason=flow_state" });
  }
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && !isAdultRegistrationNonce(flow.nonce)) {
    return response(403, { error: "adult_confirmation_required" });
  }
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(flow.verifier))));
  return googleRedirect(env, redirectUri, { state, nonce: flow.nonce, challenge, selectAccount });
}

async function deleteGoogleProof(database, token) {
  return database.prepare(`
    DELETE FROM subscriber_google_flow
    WHERE browser_digest = ?1 AND verifier IS NULL AND verified_subject IS NOT NULL
  `).bind(await digestSessionToken(token));
}

async function isRestartTester(env, proof) {
  const allowed = env.GOOGLE_RESTART_TESTER_EMAIL_SHA256;
  if (env.GOOGLE_ENROLLMENT_RESTART_ENABLED !== "true" || !/^[a-f0-9]{64}$/.test(allowed ?? "") || !proof?.verified_email) return false;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(proof.verified_email.toLowerCase()));
  const emailHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return emailHash === allowed;
}

async function hasProofSession(request, database, proof, now) {
  if (!proof.subscriber_id) return true;
  const session = readSessionCookie(request.headers.get("Cookie"));
  const actor = await findActiveSession(database, session, now);
  return actor?.subscriberId === proof.subscriber_id;
}

async function callback(request, env, now, redirectUri, fetcher, clock) {
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" });
  const query = new URL(request.url).searchParams;
  const state = query.get("state");
  const code = query.get("code");
  const failed = (reason, cookies = [clear]) => {
    logGoogleFailure(env, reason);
    const location = env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true"
      ? "/?google=failed&reason=" + reason : "/?google=failed";
    return response(303, { location, cookies });
  };
  if (query.getAll("state").length !== 1 || !validState.test(state ?? "") ||
      query.getAll("code").length > 1 || query.getAll("error").length > 1 ||
      (query.has("error") ? query.has("code") : !/^[!-~]{1,2048}$/.test(code ?? ""))) {
    return response(400, { error: "invalid_google_callback" });
  }
  const scopedToken = readGoogleFlowCookie(request, state);
  const token = scopedToken ?? readGoogleFlowCookie(request);
  const clear = googleFlowCookie("", 0, scopedToken ? state : undefined);
  if (!token) {
    if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true") return failed("browser_cookie", []);
    return response(400, { error: "invalid_google_callback" });
  }

  const digest = await digestSessionToken(token);
  let flow;
  try {
    flow = await env.DB.prepare(`
      DELETE FROM subscriber_google_flow
      WHERE browser_digest = ?1 AND state_digest = ?2 AND verifier IS NOT NULL AND expires_at > ?3
      RETURNING nonce, verifier, expires_at, coalesce(draft_role, registration_role) AS registration_role
    `).bind(digest, await digestSessionToken(state), now).first();
  } catch {
    return failed("flow_storage");
  }
  if (!flow) {
    if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true") return failed("flow_state", []);
    return response(400, { error: "invalid_google_callback" });
  }

  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && !isAdultRegistrationNonce(flow.nonce)) {
    return failed("adult_confirmation_required");
  }
  if (query.has("error")) {
    const providerError = query.get("error");
    if (providerError === "disallowed_useragent") return failed("embedded_browser");
    return failed(providerError === "access_denied" ? "access_denied" : "provider_denied");
  }

  let idToken;
  try {
    idToken = await exchangeGoogleCode({
      fetcher, code, verifier: flow.verifier, redirectUri,
      clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
    });
  } catch (error) {
    return failed(error instanceof GoogleEndpointError ? error.code : "token_exchange");
  }

  let verified;
  try {
    verified = await verifyGoogleIdentity({
      fetcher, token: idToken, clientId: env.GOOGLE_CLIENT_ID, nonce: flow.nonce, now: clock(),
    });
  } catch (error) {
    return failed(error instanceof GoogleEndpointError ? error.code : "identity_invalid");
  }
  const verifiedAt = clock();
  if (verifiedAt >= flow.expires_at) return failed("flow_expired");

  const { subject, email } = verified;
  try {
    return await completeGoogleCallback(env, {
      subject, email, state, nonce: flow.nonce, role: flow.registration_role, verifiedAt, clear, failed,
    });
  } catch {
    return failed("enrollment_storage");
  }
}

export async function completeGoogleCallback(env, { subject, email, state, nonce, role, verifiedAt, clear, failed }) {
  const identity = await env.DB.prepare(`
    SELECT subscriber_id FROM subscriber_google_identity WHERE subject = ?1
  `).bind(subject).first();
  const enrollmentEnabled = env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true";
  if (identity) {
    if (env.ACCOUNTS_ENABLED !== "true") return failed("account_unavailable");
    const session = await issueVerifiedSession(env.DB, {
      subscriberId: identity.subscriber_id, now: verifiedAt, expiresAt: verifiedAt + sessionSeconds,
    });
    if (!session) return failed("account_unavailable");
    const cookies = [clear, writeSessionCookie(session, verifiedAt)];
    if (enrollmentEnabled) {
      cookies.push(await saveGoogleProof(env.DB, { state, nonce, subject, email, role, now: verifiedAt }));
      return response(303, { location: role ? registrationLocation(role) : "/?google=signed_in", cookies });
    }
    return response(303, { location: "/", cookies });
  }

  if (!enrollmentEnabled && env.PENDING_REGISTRATION_ENABLED !== "true") return failed("enrollment_disabled");
  if (!role && enrollmentEnabled) {
    const saved = await env.DB.prepare(`
      SELECT role FROM subscriber_registration_draft WHERE subject = ?1 AND email = ?2
      ORDER BY updated_at DESC, role LIMIT 1
    `).bind(subject, email.toLowerCase()).first();
    if (registrationRoles.has(saved?.role)) role = saved.role;
  }
  const proof = await saveGoogleProof(env.DB, { state, nonce, subject, email, role, now: verifiedAt });
  return response(303, {
    location: role ? registrationLocation(role) : "/?google=registration_required",
    cookies: [clear, proof],
  });
}

async function saveGoogleProof(database, { state, nonce, subject, email, role = null, now }) {
  const proof = await createSessionSecret();
  await database.prepare(`
    INSERT INTO subscriber_google_flow
      (browser_digest, state_digest, nonce, verified_subject, verified_email, expires_at, draft_role)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    RETURNING browser_digest
  `).bind(proof.tokenDigest, await digestSessionToken(state), nonce, subject, email,
    now + registrationSeconds, role).first();
  return googleRegistrationCookie(proof.token, registrationSeconds);
}

async function enrollmentStatus(request, env, now) {
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" });
  if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true") return response(404, { error: "not_found" });
  const token = readGoogleRegistrationCookie(request);
  const missing = reason => {
    if (reason !== "status_cookie") logGoogleFailure(env, reason);
    return response(401, { body: { error: "google_verification_required", reason } });
  };
  if (!token) return missing("status_cookie");

  const proof = await readGoogleProof(env.DB, token, now);
  if (!proof) return missing("status_proof");
  if (env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" && !proof.subscriber_id && !isAdultRegistrationNonce(proof.nonce)) {
    return missing("adult_confirmation_required");
  }

  if (!await hasProofSession(request, env.DB, proof, now)) return missing("status_session");
  return response(200, { body: {
    state: proof.subscriber_id ? "signed_in" : "pending_enrollment",
    email: proof.verified_email,
    expiresAt: proof.expires_at,
    expiresIn: proof.expires_at - now,
    ...(proof.registration_role && { role: proof.registration_role }),
    ...((await isRestartTester(env, proof)) && { canRestartEnrollment: true }),
  } });
}

export async function handleGoogleEnrollmentStatus(request, env, {
  clock = () => Math.floor(Date.now() / 1000),
} = {}) {
  const { origin, protocol } = new URL(request.url);
  const requestOrigin = request.headers.get("Origin");
  if (protocol !== "https:" || origin !== env.APP_ORIGIN ||
      (requestOrigin && requestOrigin !== origin)) return response(403, { error: "origin_denied" });
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" });
  if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true" || !approvedVersions(env)) {
    return response(503, { body: { error: "enrollment_disabled", reason: "enrollment_disabled" } });
  }
  try {
    return await enrollmentStatus(request, env, clock());
  } catch {
    logGoogleFailure(env, "status_storage");
    return response(503, { body: { error: "service_unavailable", reason: "status_storage" } });
  }
}

async function pendingProof(request, env, now) {
  const token = readGoogleRegistrationCookie(request);
  const proof = token && await readGoogleProof(env.DB, token, now);
  return proof && !proof.subscriber_id ? proof : null;
}

async function readGoogleProof(database, token, now) {
  return database.prepare(`
    SELECT flow.browser_digest, flow.nonce, flow.verified_email, flow.expires_at, coalesce(flow.draft_role, flow.registration_role) AS registration_role, identity.subscriber_id
    FROM subscriber_google_flow AS flow
    LEFT JOIN subscriber_google_identity AS identity ON identity.subject = flow.verified_subject
    WHERE flow.browser_digest = ?1 AND flow.expires_at > ?2 AND flow.auth_method = 'google'
      AND flow.verified_subject IS NOT NULL AND flow.verified_email IS NOT NULL
  `).bind(await digestSessionToken(token), now).first();
}

export async function handleGoogleAuth(request, env, {
  fetcher = fetch, clock = () => Math.floor(Date.now() / 1000),
} = {}) {
  const { origin, protocol, pathname: path } = new URL(request.url);
  const requestOrigin = request.headers.get("Origin");
  if (protocol !== "https:" || origin !== env.APP_ORIGIN ||
      (requestOrigin && requestOrigin !== origin)) return response(403, { error: "origin_denied" });
  if (![root + "/start", root + "/authorize", root + "/callback", root + "/status"].includes(path)) {
    return response(404, { error: "not_found" });
  }
  if (!googleAuthConfigured(env)) return response(503, { error: "google_auth_disabled" });
  if (path === root + "/status") {
    try {
      return await enrollmentStatus(request, env, clock());
    } catch {
      logGoogleFailure(env, "status_storage");
      return response(503, { body: { error: "service_unavailable", reason: "status_storage" } });
    }
  }
  const redirectUri = env.APP_ORIGIN + root + "/callback";
  if (path === root + "/authorize") return authorize(request, env, clock(), redirectUri);
  return path === root + "/start"
    ? start(request, env, clock(), redirectUri)
    : callback(request, env, clock(), redirectUri, fetcher, clock);
}
