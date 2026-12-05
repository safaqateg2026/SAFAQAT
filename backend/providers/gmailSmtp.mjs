const sender = "safaqat.eg2026@gmail.com";
const encoder = new TextEncoder();
const safeSmtpReasons = new Set(["smtp_timeout", "smtp_closed", "smtp_reply_too_large", "smtp_invalid_reply", "smtp_unexpected_reply"]);

function logSmtpFailure(stage, error, reasonOverride) {
  const entry = { stage, reason: reasonOverride ?? (safeSmtpReasons.has(error?.message) ? error.message : "smtp_transport_error") };
  if (Number.isInteger(error?.smtpCode) && error.smtpCode >= 400 && error.smtpCode <= 599) entry.smtpCode = error.smtpCode;
  console.error("safaqat_gmail_smtp_failure", entry);
}

function base64(value) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function encodeMessage(value) {
  return base64(value).replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

async function bounded(operation, deadline = Date.now() + 8000) {
  let timer;
  try {
    const remaining = Math.min(8000, deadline - Date.now());
    if (remaining <= 0) throw new Error("smtp_timeout");
    return await Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("smtp_timeout")), remaining);
    })]);
  } finally { clearTimeout(timer); }
}

async function connectSocket() {
  const { connect } = await import("cloudflare:sockets");
  return connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on" });
}

function createProtocol(socket, deadline) {
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  let buffer = "";
  const decoder = new TextDecoder();
  return {
    async send(line) { await bounded(writer.write(encoder.encode(line + "\r\n")), deadline); },
    async reply(expected) {
      let response = "";
      for (;;) {
        const end = buffer.indexOf("\r\n");
        if (end < 0) {
          const { value, done } = await bounded(reader.read(), deadline);
          if (done) throw new Error("smtp_closed");
          buffer += decoder.decode(value, { stream: true });
          if (buffer.length + response.length > 16384) throw new Error("smtp_reply_too_large");
          continue;
        }
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (!/^\d{3}[ -]/.test(line)) throw new Error("smtp_invalid_reply");
        response += line + "\n";
        if (line[3] === " ") break;
      }
      const code = Number(response.slice(0, 3));
      if (!expected.includes(code)) {
        const error = new Error("smtp_unexpected_reply");
        error.smtpCode = code;
        throw error;
      }
      return { code, response };
    },
    close() {
      try { void reader.cancel().catch(() => {}); } catch { /* closed by peer */ }
      try { void writer.close().catch(() => {}); } catch { /* closed by peer */ }
      try { socket.close(); } catch { /* already closed */ }
    },
  };
}

export function gmailSmtpConfigured(env) {
  return typeof env.GMAIL_APP_PASSWORD === "string" && env.GMAIL_APP_PASSWORD.trim().length >= 16 &&
    /^[a-fA-F0-9]{64}$/.test(env.PHONE_EMAIL_CODE_HMAC_SECRET ?? "");
}

export async function sendGmailSmtpMessage(env, { email, subject, text, html, messageId }, { socketConnector = connectSocket, operationTimeoutMs = 8000 } = {}) {
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch {
    logSmtpFailure("preflight", null, "smtp_configuration_invalid");
    return false;
  }
  if (origin.protocol !== "https:" || origin.origin !== env.APP_ORIGIN || !gmailSmtpConfigured(env)) {
    logSmtpFailure("preflight", null, "smtp_configuration_invalid");
    return false;
  }
  if (
      typeof email !== "string" || email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) ||
      typeof subject !== "string" || /[\r\n]/.test(subject) ||
      typeof text !== "string" || typeof html !== "string" || !/^[a-f0-9-]{36}$/.test(messageId)) return false;

  let socket;
  let protocol;
  let stage = "connect";
  const deadline = Date.now() + Math.max(1, Math.min(8000, operationTimeoutMs));
  try {
    socket = await bounded(socketConnector(), deadline);
    protocol = createProtocol(socket, deadline);
    stage = "greeting";
    await protocol.reply([220]);
    stage = "ehlo_send";
    await protocol.send(`EHLO ${origin.hostname}`);
    stage = "ehlo_reply";
    await protocol.reply([250]);
    stage = "auth_login_send";
    await protocol.send("AUTH LOGIN");
    stage = "auth_login_reply";
    await protocol.reply([334]);
    stage = "auth_username_send";
    await protocol.send(base64(sender));
    stage = "auth_username_reply";
    await protocol.reply([334]);
    stage = "auth_password_send";
    await protocol.send(base64(env.GMAIL_APP_PASSWORD.replace(/\s/g, "")));
    stage = "auth_password_reply";
    await protocol.reply([235]);
    stage = "mail_from_send";
    await protocol.send(`MAIL FROM:<${sender}>`);
    stage = "mail_from_reply";
    await protocol.reply([250]);
    stage = "recipient_send";
    await protocol.send(`RCPT TO:<${email}>`);
    stage = "recipient_reply";
    await protocol.reply([250, 251]);
    stage = "data_start_send";
    await protocol.send("DATA");
    stage = "data_start_reply";
    await protocol.reply([354]);
    const boundary = `safaqat-${messageId}`;
    const body = [
      `From: SAFAQAT <${sender}>`, `To: <${email}>`,
      `Subject: =?UTF-8?B?${base64(subject)}?=`,
      `Message-ID: <${messageId}@${origin.hostname}>`, "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
      `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
      encodeMessage(text), `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
      encodeMessage(html), `--${boundary}--`, "",
    ].join("\r\n").replace(/(^|\r\n)\./g, "$1..");
    stage = "data_transmit";
    await protocol.send(body + "\r\n.");
    stage = "data_acceptance";
    await protocol.reply([250]);
    // Gmail has accepted responsibility for delivery after the DATA 250. QUIT is cleanup;
    // a lost 221 must not invalidate an already-delivered one-time setup message.
    try {
      stage = "quit_send";
      await protocol.send("QUIT");
      stage = "quit_reply";
      await bounded(protocol.reply([221]), deadline);
    } catch (error) {
      logSmtpFailure(stage, error, "smtp_quit_cleanup_failed_after_acceptance");
    }
    return true;
  } catch (error) {
    logSmtpFailure(stage, error);
    return false;
  } finally {
    if (protocol) await protocol.close();
    else if (socket) { try { socket.close(); } catch { /* already closed */ } }
  }
}
