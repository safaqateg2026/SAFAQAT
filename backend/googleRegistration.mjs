import { digestSessionToken } from "./sessions.mjs";

// Bound to the existing signed OIDC nonce; no birth date is sent before sign-in.
export const adultRegistrationNoncePrefix = "adult_";

export function isAdultRegistrationNonce(nonce) {
  return typeof nonce === "string" && nonce.startsWith(adultRegistrationNoncePrefix);
}

const flowName = "__Host-safaqat_google_flow";
const registrationName = "__Host-safaqat_google_registration";

function cookie(cookieName, token, maxAge) {
  return `${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function googleFlowCookie(token, maxAge, state) {
  return cookie(state ? flowName + "_" + state : flowName, token, maxAge);
}

export function googleRegistrationCookie(token, maxAge) {
  return cookie(registrationName, token, maxAge);
}

function readCookie(request, cookieName) {
  const entries = (request.headers.get("Cookie") ?? "").split(";")
    .map(entry => entry.trim()).filter(entry => entry.startsWith(cookieName + "="));
  const token = entries.length === 1 ? entries[0].slice(cookieName.length + 1) : "";
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export function readGoogleFlowCookie(request, state) {
  return readCookie(request, state ? flowName + "_" + state : flowName);
}

export function readGoogleRegistrationCookie(request) {
  return readCookie(request, registrationName);
}

export async function prepareGoogleRegistrationLink(database, token, subscriberId, now) {
  const digest = await digestSessionToken(token);
  return [
    // A missing or consumed proof yields NULL and aborts the entire registration batch.
    database.prepare(`
      INSERT INTO subscriber_google_identity (subject, subscriber_id, linked_at)
      VALUES ((SELECT verified_subject FROM subscriber_google_flow
        WHERE browser_digest = ?1 AND expires_at > ?3), ?2, ?3)
    `).bind(digest, subscriberId, now),
    database.prepare("DELETE FROM subscriber_google_flow WHERE browser_digest = ?1").bind(digest),
  ];
}
