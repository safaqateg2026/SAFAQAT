import { readBoundedBody } from "./providers/webhookSecurity.mjs";

const encoder = new TextEncoder();
const tokenErrorCodes = new Map([
  ["invalid_client", "token_client"],
  ["invalid_grant", "token_grant"],
  ["redirect_uri_mismatch", "token_redirect"],
]);

export function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decode(segment) {
  if (!/^[\w-]+$/.test(segment)) throw new Error("invalid_token");
  return Uint8Array.from(atob(segment.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
}

export class GoogleEndpointError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function googleJson(response) {
  const bytes = await readBoundedBody(response, 65536);
  if (!bytes) throw new Error("invalid_google_response");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function fetchGoogle(fetcher, url, options) {
  const response = await fetcher(url, {
    ...options, redirect: "manual", signal: AbortSignal.timeout(10000),
  });
  if (response.status === 0 || (response.status >= 300 && response.status < 400)) {
    throw new Error("unexpected_google_redirect");
  }
  return response;
}

export async function exchangeGoogleCode({ fetcher, code, verifier, redirectUri, clientId, clientSecret }) {
  const response = await fetchGoogle(fetcher, "https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code, code_verifier: verifier, redirect_uri: redirectUri,
      client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code",
    }),
  });
  const body = await googleJson(response);
  if (!response.ok) {
    throw new GoogleEndpointError(tokenErrorCodes.get(body?.error) ?? "token_exchange");
  }
  const token = body?.id_token;
  if (typeof token !== "string") throw new GoogleEndpointError("token_response");
  return token;
}

export async function verifyGoogleIdentity({ fetcher, token, clientId, nonce, now }) {
  if (typeof token !== "string" || token.length > 8192) throw new Error("invalid_token");
  const segments = token.split(".");
  if (segments.length !== 3) throw new Error("invalid_token");
  const [header, payload, signature] = segments;
  const { alg, kid } = JSON.parse(new TextDecoder().decode(decode(header)));
  if (alg !== "RS256" || typeof kid !== "string" || !kid || kid.length > 128) {
    throw new Error("invalid_token");
  }
  let keys;
  try {
    const response = await fetchGoogle(fetcher, "https://www.googleapis.com/oauth2/v3/certs");
    if (!response.ok) throw new Error("google_keys_unavailable");
    ({ keys } = await googleJson(response));
    if (!Array.isArray(keys)) throw new Error("google_keys_unavailable");
  } catch {
    throw new GoogleEndpointError("identity_keys");
  }
  const jwk = keys.find(key => key.kid === kid && key.kty === "RSA" &&
    key.use === "sig" && key.alg === "RS256");
  if (!jwk) throw new Error("invalid_token");
  const key = await crypto.subtle.importKey(
    "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
  );
  if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decode(signature),
    encoder.encode(`${header}.${payload}`))) throw new Error("invalid_token");

  const claims = JSON.parse(new TextDecoder().decode(decode(payload)));
  if (claims.nonce !== nonce) throw new GoogleEndpointError("identity_nonce");
  if (!["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
      claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId) ||
      !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
      !Number.isSafeInteger(claims.iat) || claims.iat > now + 60 || claims.iat < now - 660 ||
      (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) ||
      claims.email_verified !== true || typeof claims.email !== "string" ||
      claims.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email) ||
      typeof claims.sub !== "string" || !/^[!-~]{1,255}$/.test(claims.sub)) {
    throw new Error("invalid_identity");
  }
  return { subject: claims.sub, email: claims.email };
}
