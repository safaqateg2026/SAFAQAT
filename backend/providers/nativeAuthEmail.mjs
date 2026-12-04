import { gmailSmtpConfigured, sendGmailSmtpMessage } from "./gmailSmtp.mjs";

const titles = {
  confirm_email: "Confirm your SAFAQAT account",
  password_reset: "Reset your SAFAQAT password",
  migration: "Set your SAFAQAT password",
  delete_account: "Confirm your SAFAQAT account deletion",
};

const copy = {
  confirm_email: ["Confirm your email address", "This one-time link expires in 30 minutes. It will not activate your account until you confirm it.", "Confirm email", "/auth/confirm/#token="],
  password_reset: ["Reset your password", "If you requested a reset, use this one-time link within 30 minutes. Your current password remains in place until the reset is completed.", "Set a new password", "/auth/reset/#token="],
  migration: ["Set a password for your existing account", "Use this one-time link within 30 minutes to verify your email and set a SAFAQAT password. Existing marketplace records are preserved.", "Set password", "/auth/reset/#token="],
  delete_account: ["Confirm account deletion", "Confirm this request within 30 minutes. Linked marketplace records may require separate retention review; this link never deletes marketplace history.", "Review deletion request", "/auth/delete/#token="],
};

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function nativeAuthEmailConfigured(env) {
  return gmailSmtpConfigured(env);
}

export async function sendNativeAuthEmail(env, { email, purpose, token }, options) {
  const details = copy[purpose];
  if (!details || typeof email !== "string" || !/^[a-f0-9]{64}$/.test(token ?? "")) return false;
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { return false; }
  if (origin.protocol !== "https:" || origin.origin !== env.APP_ORIGIN || !nativeAuthEmailConfigured(env)) return false;

  const [heading, description, button, path] = details;
  const link = `${origin.origin}${path}${encodeURIComponent(token)}`;
  const safeHeading = escapeHtml(heading);
  const safeDescription = escapeHtml(description);
  const safeButton = escapeHtml(button);
  const safeLink = escapeHtml(link);
  const text = `SAFAQAT\n\n${heading}\n${description}\n\n${link}\n\nIf you did not request this, ignore this message.`;
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#21052f;color:#fff;font:16px/1.6 Arial,sans-serif"><main style="max-width:560px;margin:24px auto;padding:28px;background:#31004f;border:1px solid #ffdc63;border-radius:18px"><p style="color:#ffdc63;font-weight:bold;letter-spacing:.08em">SAFAQAT · صفقات</p><h1 style="font-size:24px">${safeHeading}</h1><p>${safeDescription}</p><p style="margin:28px 0"><a href="${safeLink}" style="display:inline-block;padding:13px 22px;border-radius:999px;background:#ffdc63;color:#31004f;font-weight:bold;text-decoration:none">${safeButton}</a></p><p style="color:#d9cde0;font-size:13px">If you did not request this, ignore this message. Do not forward the link.</p></main></body></html>`;
  return sendGmailSmtpMessage(env, {
    email, subject: `SAFAQAT | ${titles[purpose]}`, text, html, messageId: crypto.randomUUID(),
  }, options);
}
