import assert from "node:assert/strict";
import test from "node:test";
import { sendGmailSmtpMessage } from "../providers/gmailSmtp.mjs";

function smtpSocket({ rejectData = false, closeOnQuit = false } = {}) {
  let controller;
  let stage = 0;
  let captured = "";
  let ehlo = "";
  const encoder = new TextEncoder();
  const readable = new ReadableStream({ start(value) { controller = value; value.enqueue(encoder.encode("220 smtp.gmail.com ESMTP\r\n")); } });
  const writable = new WritableStream({ write(chunk) {
    const input = new TextDecoder().decode(chunk);
    const reply = value => controller.enqueue(encoder.encode(value));
    if (stage === 0 && input.startsWith("EHLO ")) { ehlo = input.trim(); stage++; reply("250-smtp.gmail.com\r\n250 AUTH LOGIN\r\n"); }
    else if (stage === 1 && input === "AUTH LOGIN\r\n") { stage++; reply("334 username\r\n"); }
    else if (stage === 2) { stage++; reply("334 password\r\n"); }
    else if (stage === 3) { stage++; reply("235 authenticated\r\n"); }
    else if (stage === 4 && input.startsWith("MAIL FROM:")) { stage++; reply("250 accepted\r\n"); }
    else if (stage === 5 && input.startsWith("RCPT TO:")) { stage++; reply("250 accepted\r\n"); }
    else if (stage === 6 && input === "DATA\r\n") { stage++; reply("354 send data\r\n"); }
    else if (stage === 7) {
      captured += input;
      if (captured.endsWith("\r\n.\r\n")) { stage++; reply(rejectData ? "550 rejected\r\n" : "250 queued\r\n"); }
    } else if (stage === 8 && input === "QUIT\r\n") {
      stage++;
      if (closeOnQuit) controller.close();
      else reply("221 bye\r\n");
    }
  } });
  return { socket: { readable, writable, close() {} }, getMessage: () => captured, getEhlo: () => ehlo };
}

const env = { APP_ORIGIN: "https://safaqat-testing.pages.dev", GMAIL_APP_PASSWORD: "not-a-real-secret-value", PHONE_EMAIL_CODE_HMAC_SECRET: "01".repeat(32) };
const messageId = "7ed1535f-6f0f-4dc1-8a6e-661550c1f62d";

test("Gmail SMTP uses implicit TLS socket contract and delivers UTF-8 multipart content", async () => {
  const fixture = smtpSocket();
  let connection;
  const result = await sendGmailSmtpMessage(env, {
    email: "owner@example.test", subject: "صفقات verification", text: "Code 000042",
    html: "<b>000042</b>", messageId,
  }, { socketConnector: async () => { connection = fixture.socket; return connection; } });
  assert.equal(result, true);
  const sent = fixture.getMessage();
  assert.match(sent, /^From: SAFAQAT <safaqat.eg2026@gmail.com>\r\nTo: <owner@example.test>/);
  assert.match(sent, /Subject: =\?UTF-8\?B\?/);
  assert.match(sent, /multipart\/alternative/);
  assert.ok(sent.includes(Buffer.from("Code 000042").toString("base64")));
  assert.equal(fixture.getEhlo(), "EHLO safaqat-testing.pages.dev");
  assert.ok(connection);
});

test("Gmail SMTP rejects invalid message inputs and a refused DATA response", async () => {
  const invalid = await sendGmailSmtpMessage(env, { email: "bad", subject: "x", text: "x", html: "x", messageId });
  assert.equal(invalid, false);
  const fixture = smtpSocket({ rejectData: true });
  const rejected = await sendGmailSmtpMessage(env, {
    email: "owner@example.test", subject: "SAFAQAT", text: "x", html: "x", messageId,
  }, { socketConnector: async () => fixture.socket });
  assert.equal(rejected, false);
});

test("Gmail SMTP logs only a sanitized stage and reason on transport failure", async () => {
  const originalError = console.error;
  const entries = [];
  console.error = (...args) => entries.push(args);
  try {
    const result = await sendGmailSmtpMessage(env, {
      email: "owner@example.test", subject: "SAFAQAT", text: "setup", html: "setup", messageId,
    }, { socketConnector: async () => { throw new Error("credential=must-not-be-logged"); } });
    assert.equal(result, false);
  } finally { console.error = originalError; }
  assert.deepEqual(entries, [["safaqat_gmail_smtp_failure", { stage: "connect", reason: "smtp_transport_error" }]]);
  assert.equal(JSON.stringify(entries).includes("credential="), false);
});

test("Gmail SMTP treats accepted DATA as delivered even if QUIT reply is lost", async () => {
  const fixture = smtpSocket({ closeOnQuit: true });
  const originalError = console.error;
  const entries = [];
  console.error = (...args) => entries.push(args);
  try {
    const delivered = await sendGmailSmtpMessage(env, {
      email: "owner@example.test", subject: "SAFAQAT", text: "setup", html: "setup", messageId,
    }, { socketConnector: async () => fixture.socket });
    assert.equal(delivered, true);
  } finally { console.error = originalError; }
  assert.deepEqual(entries, [["safaqat_gmail_smtp_failure", {
    stage: "quit_reply", reason: "smtp_quit_cleanup_failed_after_acceptance",
  }]]);
});

test("Gmail SMTP respects the Supabase hook's total delivery budget", async () => {
  const started = Date.now();
  const delivered = await sendGmailSmtpMessage(env, {
    email: "owner@example.test", subject: "SAFAQAT", text: "setup", html: "setup", messageId,
  }, { socketConnector: async () => { throw new Error("smtp_closed"); }, operationTimeoutMs: 4200 });
  assert.equal(delivered, false);
  assert.ok(Date.now() - started < 500);
});
