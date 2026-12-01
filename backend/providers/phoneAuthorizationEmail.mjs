import { phoneAuthorizationCard } from "./phoneAuthorizationCard.mjs";
import { gmailSmtpConfigured, sendGmailSmtpMessage } from "./gmailSmtp.mjs";

export function phoneEmailDeliveryConfigured(env) {
  return gmailSmtpConfigured(env);
}

export async function sendPhoneAuthorizationEmail(env, { email, phone, code, id, linkToken }, options) {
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

  return sendGmailSmtpMessage(env, {
    email, subject: "صفقات | SAFAQAT code", text: code,
    html: phoneAuthorizationCard(code, linkToken, origin.origin), messageId: id,
  }, options);
}

export async function sendRegistrationEmailVerification(env, { email, code, id }, options) {
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { return false; }
  if (origin.protocol !== "https:" || origin.origin !== env.APP_ORIGIN || !phoneEmailDeliveryConfigured(env) ||
      typeof email !== "string" || email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) ||
      !/^[0-9]{6}$/.test(code) || !/^[a-f0-9-]{36}$/.test(id)) return false;
  return sendGmailSmtpMessage(env, {
    email, subject: "SAFAQAT | Verify your email", messageId: id,
    text: `SAFAQAT email verification code: ${code}. This code expires in 120 seconds.`,
    html: phoneAuthorizationCard(code, null, origin.origin),
  }, options);
}
