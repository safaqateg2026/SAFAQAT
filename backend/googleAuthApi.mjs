import { reserveAuthAttempt } from "./authRateLimit.mjs";
import { base64url, exchangeGoogleCode, GoogleEndpointError, verifyGoogleIdentity } from "./googleOidc.mjs";
import { googleFlowCookie, googleRegistrationCookie, readGoogleFlowCookie, readGoogleRegistrationCookie } from "./googleRegistration.mjs";
import { createSessionSecret, digestSessionToken, findActiveSession, issueVerifiedSession } from "./sessions.mjs";
import { readSessionCookie, writeSessionCookie } from "./sessionCookie.mjs";

const root = "/api/auth/google";
const flowSeconds = 600;
const registrationSeconds = 1800;
const sessionSeconds = 3600;
const encoder = new TextEncoder();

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

export function googleAuthConfigured(env) {
  return env.GOOGLE_AUTH_ENABLED === "true" && env.ACCOUNTS_ENABLED === "true" && env.DB &&
    /^[a-zA-Z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID ?? "") &&
    typeof env.GOOGLE_CLIENT_SECRET === "string" && env.GOOGLE_CLIENT_SECRET.length >= 16;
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
  if (url.search) return response(400, { error: "invalid_request" });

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
  const nonce = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM subscriber_google_flow WHERE expires_at <= ?1").bind(now),
    env.DB.prepare(`
      INSERT INTO subscriber_google_flow (browser_digest, state_digest, nonce, verifier, expires_at)
      VALUES (?1, ?2, ?3, ?4, ?5)
    `).bind(tokenDigest, stateDigest, nonce, verifier, now + flowSeconds),
  ]);

  const location = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  location.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: "code",
    scope: "openid email", state, nonce, code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return response(303, { location: location.href, cookies: [googleFlowCookie(token, flowSeconds), googleRegistrationCookie("", 0)] });
}

async function callback(request, env, now, redirectUri, fetcher, clock) {
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" });
  const query = new URL(request.url).searchParams;
  const state = query.get("state");
  const code = query.get("code");
  const token = readGoogleFlowCookie(request);
  const clear = googleFlowCookie("", 0);
  const failed = (reason, cookies = [clear]) => {
    logGoogleFailure(env, reason);
    const location = env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true"
      ? "/?google=failed&reason=" + reason : "/?google=failed";
    return response(303, { location, cookies });
  };
  if (query.getAll("state").length !== 1 || !/^[a-f0-9]{64}$/.test(state ?? "") ||
      query.getAll("code").length > 1 || query.getAll("error").length > 1 ||
      (query.has("error") ? query.has("code") : !/^[!-~]{1,2048}$/.test(code ?? ""))) {
    return response(400, { error: "invalid_google_callback" });
  }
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
      RETURNING nonce, verifier, expires_at
    `).bind(digest, await digestSessionToken(state), now).first();
  } catch {
    return failed("flow_storage");
  }
  if (!flow) {
    if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true") return failed("flow_state", []);
    return response(400, { error: "invalid_google_callback" });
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
    return await completeGoogleCallback(env, { subject, email, state, nonce: flow.nonce, verifiedAt, clear, failed });
  } catch {
    return failed("enrollment_storage");
  }
}

async function completeGoogleCallback(env, { subject, email, state, nonce, verifiedAt, clear, failed }) {
  const identity = await env.DB.prepare(`
    SELECT subscriber_id FROM subscriber_google_identity WHERE subject = ?1
  `).bind(subject).first();
  const enrollmentEnabled = env.GOOGLE_PENDING_ENROLLMENT_ENABLED === "true";
  if (identity) {
    const session = await issueVerifiedSession(env.DB, {
      subscriberId: identity.subscriber_id, now: verifiedAt, expiresAt: verifiedAt + sessionSeconds,
    });
    if (!session) return failed("account_unavailable");
    const cookies = [clear, writeSessionCookie(session, verifiedAt)];
    if (enrollmentEnabled) {
      cookies.push(await saveGoogleProof(env.DB, { state, nonce, subject, email, now: verifiedAt }));
      return response(303, { location: "/?google=signed_in", cookies });
    }
    return response(303, { location: "/", cookies });
  }

  if (!enrollmentEnabled && env.PENDING_REGISTRATION_ENABLED !== "true") return failed("enrollment_disabled");
  const proof = await saveGoogleProof(env.DB, { state, nonce, subject, email, now: verifiedAt });
  return response(303, { location: "/?google=registration_required", cookies: [clear, proof] });
}

async function saveGoogleProof(database, { state, nonce, subject, email, now }) {
  const proof = await createSessionSecret();
  await database.prepare(`
    INSERT INTO subscriber_google_flow
      (browser_digest, state_digest, nonce, verified_subject, verified_email, expires_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    RETURNING browser_digest
  `).bind(proof.tokenDigest, await digestSessionToken(state), nonce, subject, email,
    now + registrationSeconds).first();
  return googleRegistrationCookie(proof.token, registrationSeconds);
}

async function enrollmentStatus(request, env, now) {
  if (request.method !== "GET") return response(405, { error: "method_not_allowed" });
  if (env.GOOGLE_PENDING_ENROLLMENT_ENABLED !== "true") return response(404, { error: "not_found" });
  const token = readGoogleRegistrationCookie(request);
  const missing = reason => {
    logGoogleFailure(env, reason);
    return response(401, { body: { error: "google_verification_required", reason } });
  };
  if (!token) return missing("status_cookie");

  const proof = await env.DB.prepare(`
    SELECT flow.verified_email, flow.expires_at, identity.subscriber_id
    FROM subscriber_google_flow AS flow
    LEFT JOIN subscriber_google_identity AS identity ON identity.subject = flow.verified_subject
    WHERE flow.browser_digest = ?1 AND flow.expires_at > ?2
      AND flow.verified_subject IS NOT NULL AND flow.verified_email IS NOT NULL
  `).bind(await digestSessionToken(token), now).first();
  if (!proof) return missing("status_proof");

  if (proof.subscriber_id) {
    const session = readSessionCookie(request.headers.get("Cookie"));
    const actor = await findActiveSession(env.DB, session, now);
    if (actor?.subscriberId !== proof.subscriber_id) return missing("status_session");
  }
  return response(200, { body: {
    state: proof.subscriber_id ? "signed_in" : "pending_enrollment",
    email: proof.verified_email,
    expiresAt: proof.expires_at,
    expiresIn: proof.expires_at - now,
  } });
}

export async function handleGoogleAuth(request, env, {
  fetcher = fetch, clock = () => Math.floor(Date.now() / 1000),
} = {}) {
  const { origin, protocol, pathname: path } = new URL(request.url);
  const requestOrigin = request.headers.get("Origin");
  if (protocol !== "https:" || origin !== env.APP_ORIGIN ||
      (requestOrigin && requestOrigin !== origin)) return response(403, { error: "origin_denied" });
  if (![root + "/start", root + "/callback", root + "/status"].includes(path)) {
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
  return path === root + "/start"
    ? start(request, env, clock(), redirectUri)
    : callback(request, env, clock(), redirectUri, fetcher, clock);
}
