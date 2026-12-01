import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

test("0030 preserves existing subscribers and relationships while allowing eligible activation", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = new URL("../migrations/", import.meta.url);
  const files = readdirSync(migrations)
    .filter(file => file.endsWith(".sql") && file !== "0019_sms_verification.sql").sort();
  for (const file of files.filter(file => file < "0030_six_role_simplified_registration.sql")) {
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  db.exec(`
    INSERT INTO subscriber(id,role,phone,email,full_name,birth_date,governorate_code,district_code,address,latitude,longitude,created_at)
      VALUES ('old-consumer','consumer','+201012345678','old@example.test','Old Consumer','1980-04-10','g','d','Address',30,31,100),
        ('old-supplier','supplier','+201012345679','supplier@example.test','Old Supplier','1981-05-11','g','d','Supplier address',NULL,NULL,101),
        ('old-courier','courier','+201012345680','courier@example.test','Old Courier','1982-06-12','g','d','Courier address',NULL,NULL,102);
    INSERT INTO subscriber_business VALUES ('old-supplier','Old Supplier','approved-activity','Supplier address');
    INSERT INTO subscriber_delivery(subscriber_id,vehicle_type,plate_number) VALUES ('old-courier','bicycle',NULL);
    INSERT INTO subscriber_policy_acceptance VALUES ('old-consumer','terms','v1',100);
    INSERT INTO subscriber_membership_identity VALUES ('old-consumer','SFQ-0123456789ABCDEF',100);
  `);
  const before = {
    subscribers: db.prepare("SELECT * FROM subscriber ORDER BY id").all(),
    businesses: db.prepare("SELECT * FROM subscriber_business ORDER BY subscriber_id").all(),
    delivery: db.prepare("SELECT * FROM subscriber_delivery ORDER BY subscriber_id").all(),
    policies: db.prepare("SELECT * FROM subscriber_policy_acceptance ORDER BY subscriber_id,policy").all(),
    membership: db.prepare("SELECT * FROM subscriber_membership_identity ORDER BY subscriber_id").all(),
    foreignKeys: db.prepare("PRAGMA foreign_key_list(subscriber)").all(),
    indexes: db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name='subscriber' ORDER BY name").all(),
    triggers: db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='subscriber' AND name <> 'subscriber_activation_requires_review_and_policies' ORDER BY name").all(),
  };
  const migration = readFileSync(new URL("0030_six_role_simplified_registration.sql", migrations), "utf8");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(migration);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  assert.deepEqual(db.prepare("SELECT * FROM subscriber ORDER BY id").all(), before.subscribers);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_business ORDER BY subscriber_id").all(), before.businesses);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_delivery ORDER BY subscriber_id").all(), before.delivery);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_policy_acceptance ORDER BY subscriber_id,policy").all(), before.policies);
  assert.deepEqual(db.prepare("SELECT * FROM subscriber_membership_identity ORDER BY subscriber_id").all(), before.membership);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_list(subscriber)").all(), before.foreignKeys);
  assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name='subscriber' ORDER BY name").all(), before.indexes);
  assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='subscriber' AND name <> 'subscriber_activation_requires_review_and_policies' ORDER BY name").all(), before.triggers);
  assert.deepEqual(db.prepare("SELECT subscriber_id AS id,role FROM subscriber_registered_role ORDER BY subscriber_id").all()
    .map(row => ({ id: row.id, role: row.role })), [
    { id: "old-consumer", role: "consumer" },
    { id: "old-courier", role: "courier" },
    { id: "old-supplier", role: "supplier" },
  ]);

  const policies = ["terms", "privacy", "commission", "sales_purchase", "delivery"];
  for (const id of ["old-supplier", "old-courier"]) {
    for (const policy of policies) db.prepare("INSERT INTO subscriber_policy_acceptance VALUES(?,?,'v2',200)").run(id, policy);
    db.prepare("UPDATE subscriber SET phone_verified_at=200,email_verified_at=200,state='active' WHERE id=?").run(id);
  }
  assert.deepEqual(db.prepare("SELECT id,state FROM subscriber WHERE id IN ('old-supplier','old-courier') ORDER BY id").all()
    .map(row => ({ id: row.id, state: row.state })), [
    { id: "old-courier", state: "active" }, { id: "old-supplier", state: "active" },
  ]);
  assert.throws(() => db.exec("INSERT INTO subscriber_coverage VALUES('old-supplier','g','governorate',NULL,NULL,NULL)"), /service verification required/);
  assert.throws(() => db.exec("INSERT INTO courier_marketplace_presence VALUES('old-courier',1,30,31,201,500)"), /courier_not_eligible/);
  db.prepare("INSERT INTO subscriber_verification_review VALUES('review-s','old-supplier','admin','approved',NULL,201)").run();
  db.prepare("INSERT INTO subscriber_verification_review VALUES('review-c','old-courier','admin','approved',NULL,201)").run();
  db.exec("INSERT INTO subscriber_coverage VALUES('old-supplier','g','governorate',NULL,NULL,NULL)");
  db.exec("INSERT INTO courier_marketplace_presence VALUES('old-courier',1,30,31,202,3000000000)");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM marketplace_available_courier WHERE subscriber_id='old-courier'").get().count, 1);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
});
