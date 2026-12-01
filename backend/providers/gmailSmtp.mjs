const sender = "safaqat.eg2026@gmail.com";
const encoder = new TextEncoder();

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

async function bounded(operation) {
  let timer;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("smtp_timeout")), 8000);
    })]);
  } finally { clearTimeout(timer); }
}

async function connectSocket() {
  const { connect } = await import("cloudflare:sockets");
  return connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on" });
}

function createProtocol(socket) {
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  let buffer = "";
  const decoder = new TextDecoder();
  return {
    async send(line) { await bounded(writer.write(encoder.encode(line + "\r\n"))); },
    async reply(expected) {
      let response = "";
      for (;;) {
        const end = buffer.indexOf("\r\n");
        if (end < 0) {
          const { value, done } = await bounded(reader.read());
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
      if (!expected.includes(code)) throw new Error("smtp_unexpected_reply");
      return { code, response };
    },
    async close() {
      try { await reader.cancel(); } catch { /* closed by peer */ }
      try { await writer.close(); } catch { /* closed by peer */ }
      try { socket.close(); } catch { /* already closed */ }
    },
  };
}

export function gmailSmtpConfigured(env) {
  return typeof env.GMAIL_APP_PASSWORD === "string" && env.GMAIL_APP_PASSWORD.trim().length >= 16 &&
    /^[a-fA-F0-9]{64}$/.test(env.PHONE_EMAIL_CODE_HMAC_SECRET ?? "");
}

export async function sendGmailSmtpMessage(env, { email, subject, text, html, messageId }, { socketConnector = connectSocket } = {}) {
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { return false; }
  if (origin.protocol !== "https:" || origin.origin !== env.APP_ORIGIN || !gmailSmtpConfigured(env) ||
      typeof email !== "string" || email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) ||
      typeof subject !== "string" || /[\r\n]/.test(subject) ||
      typeof text !== "string" || typeof html !== "string" || !/^[a-f0-9-]{36}$/.test(messageId)) return false;

  let socket;
  let protocol;
  try {
    socket = await socketConnector();
    protocol = createProtocol(socket);
    await protocol.reply([220]);
    await protocol.send("EHLO safaqat-59e.pages.dev");
    await protocol.reply([250]);
    await protocol.send("AUTH LOGIN");
    await protocol.reply([334]);
    await protocol.send(base64(sender));
    await protocol.reply([334]);
    await protocol.send(base64(env.GMAIL_APP_PASSWORD.replace(/\s/g, "")));
    await protocol.reply([235]);
    await protocol.send(`MAIL FROM:<${sender}>`);
    await protocol.reply([250]);
    await protocol.send(`RCPT TO:<${email}>`);
    await protocol.reply([250, 251]);
    await protocol.send("DATA");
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
    await protocol.send(body + "\r\n.");
    await protocol.reply([250]);
    await protocol.send("QUIT");
    await protocol.reply([221]);
    return true;
  } catch {
    return false;
  } finally {
    if (protocol) await protocol.close();
    else if (socket) { try { socket.close(); } catch { /* already closed */ } }
  }
}
