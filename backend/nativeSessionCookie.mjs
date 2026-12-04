const cookieName = "__Host-safaqat_native_session";
const attributes = "Path=/; Secure; HttpOnly; SameSite=Lax";
const persistentSeconds = 30 * 24 * 60 * 60;

export function writeNativeSessionCookie(token, maxAge = persistentSeconds) {
  if (!/^[a-f0-9]{64}$/.test(token ?? "") || !Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > persistentSeconds) {
    throw new TypeError("invalid native session cookie");
  }
  return `${cookieName}=${token}; ${attributes}; Max-Age=${maxAge}`;
}

export function clearNativeSessionCookie() {
  return `${cookieName}=; ${attributes}; Max-Age=0`;
}

export function readNativeSessionCookie(cookieHeader) {
  const entries = (cookieHeader ?? "").split(";").map(entry => entry.trim())
    .filter(entry => entry.startsWith(cookieName + "="));
  const token = entries.length === 1 ? entries[0].slice(cookieName.length + 1) : "";
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}
