import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

test("0032 through 0035 preserve subscriber data and create empty private admin tables", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys=ON");
  const migrations = new URL("../migrations/", import.meta.url);
  const files = readdirSync(migrations).filter(file => file.endsWith(".sql") && file !== "0019_sms_verification.sql").sort();
  for (const file of files.filter(file => file < "0030_six_role_simplified_registration.sql")) {
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  db.exec(`INSERT INTO subscriber
    (id, role, phone, email, full_name, birth_date, governorate_code, district_code, address, latitude, longitude, created_at)
    VALUES ('existing-consumer', 'consumer', '+201012345678', 'existing@example.test', 'Existing Subscriber',
      '1984-02-03', 'governorate', 'district', 'Existing address', 30, 31, 100)`);
  db.exec("INSERT INTO subscriber_membership_identity VALUES ('existing-consumer', 'SFQ-0123456789ABCDEF', 100)");
  for (const file of files.filter(file => file >= "0030_six_role_simplified_registration.sql" && file < "0032_owner_bootstrap.sql")) {
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  db.exec("INSERT INTO subscriber_email_identity VALUES ('existing-subject', 'existing-consumer', 'existing@example.test', 100)");
  const before = {
    subscriber: db.prepare("SELECT * FROM subscriber WHERE id='existing-consumer'").get(),
    membership: db.prepare("SELECT * FROM subscriber_membership_identity WHERE subscriber_id='existing-consumer'").get(),
    role: db.prepare("SELECT * FROM subscriber_registered_role WHERE subscriber_id='existing-consumer'").get(),
    email: db.prepare("SELECT * FROM subscriber_email_identity WHERE subscriber_id='existing-consumer'").get(),
    foreignKeys: db.prepare("PRAGMA foreign_key_list(subscriber_email_identity)").all(),
  };
  db.exec(readFileSync(new URL("0032_owner_bootstrap.sql", migrations), "utf8"));
  db.exec(readFileSync(new URL("0033_owner_bootstrap_delivery_attempts.sql", migrations), "utf8"));
  assert.deepEqual(db.prepare("SELECT * FROM subscriber WHERE id='existing-consumer'").get(), before.subscriber);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_membership_identity WHERE subscriber_id='existing-consumer'").get(), before.membership);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_registered_role WHERE subscriber_id='existing-consumer'").get(), before.role);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_email_identity WHERE subscriber_id='existing-consumer'").get(), before.email);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_list(subscriber_email_identity)").all(), before.foreignKeys);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM administrator_owner").get().count, 0);
  db.prepare(`INSERT INTO administrator_owner_bootstrap
    (id, email, membership_number, created_at, expires_at)
    VALUES ('000000', 'safaqat.eg2026@gmail.com', '000000', 100, 700)`).run();
  db.prepare(`INSERT INTO administrator_owner_bootstrap_delivery_attempt
    (delivery_id, bootstrap_id, requested_at, completed_at, outcome, failure_stage)
    VALUES ('${"a".repeat(32)}', '000000', 200, 201, 'failed', 'smtp_delivery')`).run();
  db.prepare(`INSERT INTO administrator_owner_bootstrap_delivery_attempt
    (delivery_id, bootstrap_id, requested_at, completed_at, outcome)
    VALUES ('${"b".repeat(32)}', '000000', 300, 301, 'smtp_accepted')`).run();
  assert.deepEqual(db.prepare("SELECT outcome, failure_stage FROM administrator_owner_bootstrap_delivery_attempt ORDER BY requested_at").all().map(row => ({
    outcome: row.outcome, failure_stage: row.failure_stage,
  })), [
    { outcome: "failed", failure_stage: "smtp_delivery" },
    { outcome: "smtp_accepted", failure_stage: null },
  ]);

  db.prepare(`INSERT INTO administrator_owner
    (administrator_id, membership_number, email, email_verified_at, mfa_secret_ciphertext, mfa_secret_iv,
     mfa_secret_salt, mfa_last_step, smtp_test_enabled, smtp_test_expires_at, created_at)
    VALUES ('000000', '000000', 'safaqat.eg2026@gmail.com', 100, ?, ?, ?, 1, 0, NULL, 100)`)
    .run("a".repeat(64), "b".repeat(24), "c".repeat(32));
  db.exec(readFileSync(new URL("0034_owner_mfa_rotation.sql", migrations), "utf8"));
  const mfaState = db.prepare("SELECT rotation_required, rotated_at FROM administrator_owner_mfa_state WHERE administrator_id='000000'").get();
  assert.equal(mfaState.rotation_required, 1);
  assert.equal(mfaState.rotated_at, null);
  const ownerBeforeAdminMigration = db.prepare("SELECT * FROM administrator_owner WHERE administrator_id='000000'").get();
  db.exec(readFileSync(new URL("0035_owner_admin_console.sql", migrations), "utf8"));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_admin_test_subscriber_fixture").get().count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_admin_catalog_company").get().count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_admin_catalog_category").get().count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM owner_admin_catalog_product").get().count, 0);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber WHERE id='existing-consumer'").get(), before.subscriber);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_membership_identity WHERE subscriber_id='existing-consumer'").get(), before.membership);
  assert.deepEqual(db.prepare("SELECT * FROM administrator_owner WHERE administrator_id='000000'").get(), ownerBeforeAdminMigration);
  assert.deepEqual(db.prepare("SELECT rotation_required, rotated_at FROM administrator_owner_mfa_state WHERE administrator_id='000000'").get(), mfaState);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
