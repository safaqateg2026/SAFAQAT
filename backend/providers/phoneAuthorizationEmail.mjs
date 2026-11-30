import { phoneAuthorizationCard } from "./phoneAuthorizationCard.mjs";

const sender = "safaqat.eg2026@gmail.com";
const sendScope = "https://www.googleapis.com/auth/gmail.send";
const tokenUrl = "https://oauth2.googleapis.com/token";
const sendUrl = "https://gmail.googleapis.com/gmail/v1/users/" + encodeURIComponent(sender) + "/messages/send";

export function phoneEmailDeliveryConfigured(env) {
  return [env.GMAIL_CLIENT_ID, env.GMAIL_CLIENT_SECRET, env.GMAIL_REFRESH_TOKEN]
    .every(value => typeof value === "string" && value.trim().length > 0) &&
    /^[a-fA-F0-9]{64}$/.test(env.PHONE_EMAIL_CODE_HMAC_SECRET ?? "");
}

function base64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  return btoa(String.fromCharCode(...bytes));
}

export async function sendPhoneAuthorizationEmail(env, { email, phone, code, id, linkToken }, fetcher = fetch) {
  let origin;
  try {
    origin = new URL(env.APP_ORIGIN);
  } catch {
    return false;
  }
  if (origin.protocol !== "https:" || origin.origin !== env.APP_ORIGIN ||
      !phoneEmailDeliveryConfigured(env) || typeof email !== "string" || email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) ||
      !/^\+201[0125][0-9]{8}$/.test(phone) || !/^[0-9]{6}$/.test(code) ||
      !/^[a-f0-9-]{36}$/.test(id)) return false;

  // Workers returns redirects in manual mode. The status checks below reject them.
  const tokenResponse = await fetcher(tokenUrl, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID,
      client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN,
      grant_type: "refresh_token",
      scope: sendScope,
    }),
  });
  if (!tokenResponse.ok) return false;
  const token = await tokenResponse.json();
  if (token?.scope !== sendScope || !/^Bearer$/i.test(token.token_type) ||
      typeof token.access_token !== "string" || !/^[A-Za-z0-9._~+/-]+=*$/.test(token.access_token)) return false;

  const subject = base64Utf8("صفقات | SAFAQAT Verification Code");
  const boundary = "safaqat-" + id;
  const mimePart = (type, content) => [
    "--" + boundary,
    `Content-Type: text/${type}; charset=UTF-8`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Utf8(content).match(/.{1,76}/g).join("\r\n"),
  ];
  const message = [
    `From: SAFAQAT <${sender}>`,
    `To: <${email}>`,
    `Subject: =?UTF-8?B?${subject}?=`,
    `Message-ID: <${id}@${origin.hostname}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    ...mimePart("plain", code),
    ...mimePart("html", phoneAuthorizationCard(code, linkToken, origin.origin)),
    "--" + boundary + "--",
    "",
  ].join("\r\n");
  const raw = base64Utf8(message).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const response = await fetcher(sendUrl, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Bearer " + token.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  return response.ok;
}
