import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("migration 0028 preserves existing Google proofs, phone authorizations and drafts", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const directory = new URL("../migrations/", import.meta.url);
  const name = "0028_google_registration_submission.sql";
  for (const migration of readdirSync(directory).filter(file => file.endsWith(".sql") &&
    file !== "0019_sms_verification.sql" && file < name).sort()) {
    db.exec(readFileSync(new URL(migration, directory), "utf8"));
  }
  db.exec(`
    INSERT INTO subscriber_google_flow
      (browser_digest, state_digest, nonce, verified_subject, verified_email, expires_at, draft_role)
      VALUES ('browser', 'state', 'nonce', 'subject', 'user@example.test', 99999, 'consumer');
    INSERT INTO subscriber_pending_email_phone VALUES ('subject', 'user@example.test', '+201012345678', 10);
    INSERT INTO subscriber_registration_draft VALUES ('subject', 'user@example.test', 'consumer', '{}', 2, 1, 10);
  `);
  const snapshot = () => [
    db.prepare("SELECT * FROM subscriber_google_flow").all(),
    db.prepare("SELECT * FROM subscriber_pending_email_phone").all(),
    db.prepare("SELECT * FROM subscriber_registration_draft").all(),
    db.prepare("SELECT * FROM subscriber").all(),
  ];
  const before = snapshot();
  const migration = readFileSync(new URL(name, directory), "utf8");
  db.exec("BEGIN");
  db.exec(migration);
  assert.deepEqual(snapshot(), before);
  db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'subscriber_google_registration_submission'").get(), undefined);
  db.exec(migration);
  assert.deepEqual(snapshot(), before);
  assert.equal(db.prepare("SELECT COUNT(*) AS total FROM subscriber_google_registration_submission").get().total, 0);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
});
