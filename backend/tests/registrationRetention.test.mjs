import assert from "node:assert/strict";
import test from "node:test";
import worker from "../cloud/worker.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

test("temporary OTP cleanup preserves verification flows, old drafts, and pending authorizations", async t => {
  const { database, sql } = databaseForTest(t);
  const now = Math.floor(Date.now() / 1000);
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

test("native auth request cleanup expires transient records and preserves accounts", async t => {
  const { database, sql } = databaseForTest(t);
  const now = Math.floor(Date.now() / 1000);
  const day = 86400;
  sql.prepare(`INSERT INTO subscriber_native_account
    (id,email,full_name,password_hash,account_state,preferred_role,terms_version,privacy_version,age_eligible,accepted_at,created_at,email_verified_at,password_changed_at)
    VALUES ('retention-account','retention@example.test','Synthetic','hash','active','consumer','terms','privacy',1,?1,?1,?1,?1)`).run(now - 40 * day);
  const insertAccount = sql.prepare(`INSERT INTO subscriber_native_account
    (id,email,full_name,password_hash,account_state,preferred_role,terms_version,privacy_version,age_eligible,accepted_at,created_at)
    VALUES (?1,?2,'Synthetic','hash','pending_email','consumer','terms','privacy',1,?3,?3)`);
  insertAccount.run("stale-pending", "stale@example.test", now - 2 * 3600);
  insertAccount.run("live-pending", "live@example.test", now - 600);
  const insertChallenge = sql.prepare(`INSERT INTO subscriber_native_challenge
    (id,account_id,purpose,token_digest,created_at,expires_at) VALUES (?1,'retention-account','confirm_email',?2,?3,?4)`);
  insertChallenge.run("old-challenge", "a".repeat(64), now - 10 * day, now - 9 * day);
  insertChallenge.run("fresh-challenge", "b".repeat(64), now - 2 * day, now - day);
  sql.prepare(`INSERT INTO subscriber_native_challenge(id,account_id,purpose,token_digest,created_at,expires_at)
    VALUES ('stale-confirm','stale-pending','confirm_email',?1,?2,?3)`)
    .run("e".repeat(64), now - 2 * 3600, now - 3600);
  sql.prepare(`INSERT INTO subscriber_native_challenge(id,account_id,purpose,token_digest,created_at,expires_at)
    VALUES ('live-confirm','live-pending','confirm_email',?1,?2,?3)`)
    .run("f".repeat(64), now - 600, now + 1200);
  sql.prepare(`INSERT INTO subscriber_native_session(token_digest,account_id,issued_at,last_seen_at,expires_at)
    VALUES (?1,'retention-account',?2,?3,?4)`).run("c".repeat(64), now - 40 * day, now - 35 * day, now - 30 * day);
  sql.prepare("INSERT INTO subscriber_auth_rate_limit(action,subject_digest,window_start,attempts) VALUES ('challenge_issue',?1,?2,1)")
    .run("d".repeat(64), now - 10 * day);
  const pending = [];
  const response = await worker.fetch(new Request("https://demo.example/api/auth/native/config"), {
    APP_ORIGIN: "https://demo.example", DB: database, NATIVE_AUTH_RETENTION_ENABLED: "true",
  }, { waitUntil: promise => pending.push(promise) });
  assert.equal(response.status, 200);
  await Promise.all(pending);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_native_challenge WHERE id='old-challenge'").get().count, 0);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_native_challenge WHERE id='fresh-challenge'").get().count, 1);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_native_session").get().count, 0);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_auth_rate_limit").get().count, 0);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_native_account WHERE id='retention-account'").get().count, 1);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_native_account WHERE id='stale-pending'").get().count, 0);
  assert.equal(sql.prepare("SELECT count(*) AS count FROM subscriber_native_account WHERE id='live-pending'").get().count, 1);
});
