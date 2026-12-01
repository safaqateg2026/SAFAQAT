import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloud/worker.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

test("temporary OTP cleanup preserves verification flows, old drafts, and pending authorizations", async t => {
  const { database, sql } = databaseForTest(t);
  const now = 1800000000;
  const day = 86400;
  const draft = sql.prepare("INSERT INTO subscriber_registration_draft VALUES (?, ?, ?, '{}', 1, 0, ?)");
  const pending = sql.prepare("INSERT INTO subscriber_pending_email_phone VALUES (?, ?, '+201012345678', ?)");
  const flow = sql.prepare("INSERT INTO subscriber_google_flow(browser_digest,state_digest,nonce,expires_at) VALUES (?, ?, 'nonce', ?)");
  const challenge = sql.prepare(`
    INSERT INTO subscriber_email_phone_challenge(subject_digest,id,flow_digest,phone,code_digest,resend_at,expires_at)
    VALUES (?, ?, ?, '+201012345678', 'digest', ?, ?)
  `);
  for (const subject of ["stale", "active", "no-draft"]) {
    pending.run(subject, "test@example.test", now - 31 * day);
  }
  draft.run("stale", "test@example.test", "merchant", now - 31 * day);
  draft.run("stale", "test@example.test", "courier", now - 30 * day);
  draft.run("active", "test@example.test", "merchant", now - 31 * day);
  draft.run("active", "test@example.test", "courier", now - day);
  for (const [id, expires] of [["expired", now - 7 * day], ["fresh", now - 7 * day + 1]]) {
    flow.run(id, id, expires);
    challenge.run(id, id, id, expires - 60, expires);
  }
  const trigger = { scheduledTime: now * 1000 };
  await worker.scheduled(trigger, { DB: database });
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_registration_draft").get().count, 4);
  for (let i = 0; i < 2; i++) {
    await worker.scheduled(trigger, { DB: database, TEMPORARY_OTP_RETENTION_ENABLED: "true" });
  }
  assert.deepEqual(sql.prepare("SELECT subject FROM subscriber_registration_draft ORDER BY subject").all().map(row => row.subject), ["active", "active", "stale", "stale"]);
  assert.deepEqual(sql.prepare("SELECT subject FROM subscriber_pending_email_phone ORDER BY subject").all().map(row => row.subject), ["active", "no-draft", "stale"]);
  assert.deepEqual(sql.prepare("SELECT browser_digest FROM subscriber_google_flow ORDER BY browser_digest").all().map(row => row.browser_digest), ["expired", "fresh"]);
  assert.deepEqual(sql.prepare("SELECT id FROM subscriber_email_phone_challenge").all().map(row => row.id), ["fresh"]);
});
