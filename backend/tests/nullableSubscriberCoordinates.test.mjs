import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { databaseForTest } from "./sqliteAdapter.mjs";
import { discoverRetailers } from "../retailerDiscovery.mjs";

test("0029 preserves existing rows, indexes, triggers and foreign keys", t => {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir).filter(file => file.endsWith(".sql") &&
    file !== "0019_sms_verification.sql" && file < "0029_nullable_subscriber_coordinates.sql").sort()) {
    sql.exec(readFileSync(new URL(name, dir), "utf8"));
  }
  sql.exec(`
    INSERT INTO subscriber(id,role,phone,email,full_name,birth_date,governorate_code,district_code,address,latitude,longitude,created_at)
      VALUES ('located','consumer','+201012345678',NULL,'Located','1990-01-01','g','d','Address',30,31,100);
    INSERT INTO subscriber_policy_acceptance VALUES ('located','terms','v1',100);
    INSERT INTO subscriber_membership_identity VALUES ('located','SFQ-0123456789ABCDEF',100);
  `);
  sql.exec("UPDATE subscriber SET phone_verified_at=99 WHERE id='located'");
  const rows = sql.prepare("SELECT * FROM subscriber ORDER BY id").all();
  const policies = sql.prepare("SELECT * FROM subscriber_policy_acceptance ORDER BY subscriber_id").all();
  const memberships = sql.prepare("SELECT * FROM subscriber_membership_identity ORDER BY subscriber_id").all();
  const indexes = sql.prepare("SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name='subscriber' ORDER BY name").all();
  const triggers = sql.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='subscriber' ORDER BY name").all();
  sql.exec("BEGIN IMMEDIATE");
  try {
    sql.exec(readFileSync(new URL("0029_nullable_subscriber_coordinates.sql", dir), "utf8"));
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
  assert.deepEqual(sql.prepare("SELECT * FROM subscriber ORDER BY id").all(), rows);
  assert.deepEqual(sql.prepare("SELECT * FROM subscriber_policy_acceptance ORDER BY subscriber_id").all(), policies);
  assert.deepEqual(sql.prepare("SELECT * FROM subscriber_membership_identity ORDER BY subscriber_id").all(), memberships);
  assert.deepEqual(sql.prepare("SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name='subscriber' ORDER BY name").all(), indexes);
  const afterTriggers = sql.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='subscriber' ORDER BY name").all();
  const retainedTriggers = triggers.filter(row => row.name !== "subscriber_activation_requires_review_and_policies");
  assert.deepEqual(afterTriggers.filter(row => !["subscriber_coordinates_paired_insert", "subscriber_coordinates_paired_update"].includes(row.name)
    && row.name !== "subscriber_activation_requires_review_and_policies"), retainedTriggers);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(), []);
  sql.exec(`INSERT INTO subscriber(id,role,phone,full_name,birth_date,governorate_code,district_code,address,created_at)
    VALUES('manual','consumer','+201112345678','Manual','1990-01-01','g','d','Manual address',101)`);
  assert.equal(sql.prepare("SELECT latitude,longitude FROM subscriber WHERE id='manual'").get().latitude, null);
  assert.throws(() => sql.exec(`INSERT INTO subscriber(id,role,phone,full_name,birth_date,governorate_code,district_code,address,latitude,created_at)
    VALUES('bad','consumer','+201212345678','Bad','1990-01-01','g','d','a',30,100)`), /coordinates must be supplied as a pair/);
  const policiesFor = role => ["terms", "privacy", "commission", ...(role === "courier" ? [] : ["sales_purchase"]),
    ...(role === "consumer" || role === "courier" ? ["delivery"] : [])];
  for (const role of ["consumer", "retailer", "supplier", "courier"]) {
    const id = `activate-${role}`;
    const phone = `+201${String(300000000 + ["consumer", "retailer", "supplier", "courier"].indexOf(role)).padStart(9,"0")}`;
    sql.prepare(`INSERT INTO subscriber(id,role,phone,email,full_name,birth_date,governorate_code,district_code,address,created_at)
      VALUES(?,?,?,?,'Test','1990-01-01','g','d','Address',100)`).run(id, role, phone,
        role === "consumer" ? null : `${id}@example.test`);
    for (const policy of policiesFor(role)) sql.prepare(`INSERT INTO subscriber_policy_acceptance VALUES(?,?, 'v1',100)`).run(id,policy);
    sql.prepare(`UPDATE subscriber SET phone_verified_at=100,email_verified_at=CASE WHEN email IS NULL THEN NULL ELSE 100 END WHERE id=?`).run(id);
    if (role === "consumer" || role === "retailer") {
      sql.prepare("UPDATE subscriber SET state='active' WHERE id=?").run(id);
    } else {
      assert.throws(() => sql.prepare("UPDATE subscriber SET state='active' WHERE id=?").run(id), /role requires document review/);
    }
  }
});

test("retailer discovery excludes manual addresses from distance results", async t => {
  const { database, sql } = databaseForTest(t);
  const { saveRegistration } = await import("../registration.mjs");
  const policies = new Map(["terms","privacy","commission","sales_purchase","delivery"].map(key => [key,"v1"]));
  const catalogs = { today:"2026-12-01", districts:new Map([["g",new Set(["d"])]]),
    activities:new Set(["a"]), policyVersions:policies };
  const ids = {};
  for (const [id,phone,latitude,longitude] of [
    ["buyer","+201012345678",30,31],["manual-retailer","+201112345678",null,null],
    ["gps-retailer","+201212345678",30,31],
  ]) {
    const result = await saveRegistration(database, { role:id==="buyer"?"consumer":"retailer", phone,
      email:id==="buyer"?null:phone.slice(-10)+"@example.test", fullName:id, birthDate:"1990-01-01",
      governorateCode:"g",districtCode:"d",address:"Address",latitude,longitude,
      business:id==="buyer"?undefined:{name:"Shop",activityCode:"a",premisesAddress:"Shop"},
      policyVersions:Object.fromEntries(policies), },catalogs,100);
    sql.prepare("UPDATE subscriber SET phone_verified_at=101,email_verified_at=CASE WHEN email IS NOT NULL THEN 101 END,state='active' WHERE id=?").run(result.subscriberId);
    if (id !== "buyer") sql.prepare(`INSERT INTO subscriber_coverage(subscriber_id,governorate_code,mode)
      VALUES (?, 'g','governorate')`).run(result.subscriberId);
    ids[id] = result.subscriberId;
  }
  const result = await discoverRetailers(database,{subscriberId:ids.buyer},{governorateCode:"g",districtCode:"d",latitude:30,longitude:31});
  assert.deepEqual(result.retailers.map(row=>row.retailerId),[ids["gps-retailer"]]);
});

test("eligible consumer activation and administrator suspension/reactivation are audited", async t => {
  const { database, sql } = databaseForTest(t);
  const { saveRegistration } = await import("../registration.mjs");
  const policyVersions = new Map(["terms","privacy","commission","sales_purchase","delivery"].map(key => [key,"v1"]));
  const result = await saveRegistration(database, { role:"consumer", phone:"+201333333333", fullName:"Activation Test",
    birthDate:"1990-01-01", governorateCode:"g", districtCode:"d", address:"Manual address",
    policyVersions:Object.fromEntries(policyVersions), }, { today:"2026-12-01", districts:new Map([["g", new Set(["d"])]]),
      activities:new Set(), policyVersions }, 100);
  sql.prepare("UPDATE subscriber SET phone_verified_at=101,state='active' WHERE id=?").run(result.subscriberId);
  sql.prepare("INSERT INTO administrator_permission(administrator_id,permission) VALUES ('admin-1','account_suspend')").run();
  const { createAdminApi } = await import("../adminApi.mjs");
  const admin = createAdminApi({ database, authenticateAdministrator: async () => ({ administratorId:"admin-1", mfaVerified:true }),
    clock: () => 102 });
  const action = (name, reason) => admin(new Request(`https://admin.example/api/admin/subscribers/${result.subscriberId}/${name}`,
    { method:"POST", headers:{ "Content-Type":"application/json", Origin:"https://admin.example" }, body:JSON.stringify({ reason }) }));
  assert.equal((await action("suspend", "Review requested")).status,200);
  assert.equal(sql.prepare("SELECT state FROM subscriber WHERE id=?").get(result.subscriberId).state,"suspended");
  assert.equal((await action("reactivate", "Issue corrected")).status,200);
  assert.equal(sql.prepare("SELECT state FROM subscriber WHERE id=?").get(result.subscriberId).state,"active");
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_suspension WHERE subscriber_id=?").get(result.subscriberId).n,1);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_reactivation WHERE subscriber_id=?").get(result.subscriberId).n,1);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_audit_event WHERE subscriber_id=? AND event_type='state_changed'").get(result.subscriberId).n,2);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(),[]);
});

test("Google completion activates manual-address consumers and merchants once; incomplete drafts stay blocked", async t => {
  const { database, sql } = databaseForTest(t);
  const { googleRegistrationSubmission } = await import("../googleRegistrationSubmission.mjs");
  const { createApprovedDistricts } = await import("../registrationCatalogs.mjs");
  const activities = (await import("../../shared/businessActivities.json", { with: { type:"json" } })).default;
  const [governorateCode, districts] = createApprovedDistricts().entries().next().value;
  const districtCode = districts.values().next().value;
  const versions = { terms:"v1", privacy:"v1", commission:"v1", sales:"v1", delivery:"v1" };
  const env = { DB:database, GOOGLE_REGISTRATION_SUBMISSION_ENABLED:"true",
    GOOGLE_REGISTRATION_POLICY_VERSIONS:JSON.stringify(versions) };
  for (const role of ["consumer", "merchant"]) {
    const subject = `subject-${role}`;
    const email = `${role}@example.test`;
    const phone = role === "consumer" ? "+201444444444" : "+201555555555";
    const digest = role.padEnd(64,"x");
    const business = role === "merchant" ? { businessName:"Shop", activityCode:activities.retailer[0].id,
      premisesAddress:"Shop address" } : {};
    const fields = { fullName:"Verified Subscriber", consumerBirthDate:"1990-01-01", governorateCode,
      districtCode, address:"Manual address", locationSource:"manual", ...business,
      _confirmations:{ basics:phone, location:phone, ...(role === "merchant" ? { business:phone } : {}) } };
    sql.prepare(`INSERT INTO subscriber_google_flow(browser_digest,state_digest,nonce,verified_subject,verified_email,expires_at,draft_role)
      VALUES(?,?,'n',?,?,5000,?)`).run(digest,digest,subject,email,role);
    sql.prepare(`INSERT INTO subscriber_pending_email_phone(subject,email,phone,authorized_at) VALUES(?,?,?,1000)`)
      .run(subject,email,phone);
    sql.prepare(`INSERT INTO subscriber_registration_draft(subject,email,role,fields,step,revision,updated_at)
      VALUES(?,?,?, ?,3,1,1000)`).run(subject,email,role,JSON.stringify(fields));
    if (role === "consumer") sql.prepare(`INSERT INTO subscriber_google_registration_submission
      (id,subject,email,phone,role,draft_revision,confirmed_fields,policy_versions,phone_authorized_at,accepted_at)
      VALUES('prior-pending',?,?,?,?,1,?,?,1000,1000)`).run(subject,email,phone,role,JSON.stringify(fields),JSON.stringify(versions));
    const response = await googleRegistrationSubmission(env, { verified_subject:subject,verified_email:email,
      registration_role:role,email_authorized_phone:phone,digest }, "POST",
      { accepted:true,revision:1,policyVersions:versions }, 1001);
    assert.equal(response.status,201,JSON.stringify(response.body));
    if (role === "consumer") assert.equal(response.body.submission.id,"prior-pending");
    assert.equal(response.body.submission.state,"active");
    assert.match(response.body.submission.membershipNumber,/^SFQ-[0-9A-F]{16}$/);
    const account = sql.prepare("SELECT id,role,state,latitude,longitude,phone_verified_at,email_verified_at FROM subscriber WHERE email=?").get(email);
    assert.equal(account.role,role === "merchant" ? "retailer" : "consumer");
    assert.equal(account.state,"active");
    assert.equal(account.latitude,null);
    assert.equal(account.longitude,null);
    assert.equal(account.phone_verified_at,1000);
    assert.equal(account.email_verified_at,1000);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_membership_identity WHERE subscriber_id=?").get(account.id).n,1);
    const duplicate = await googleRegistrationSubmission(env, { verified_subject:subject,verified_email:email,
      registration_role:role,email_authorized_phone:phone,digest }, "POST",
      { accepted:true,revision:1,policyVersions:versions }, 1002);
    assert.equal(duplicate.status,200);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber WHERE email=?").get(email).n,1);
  }
  const blocked = await googleRegistrationSubmission(env, { verified_subject:"supplier",verified_email:"s@example.test",
    registration_role:"supplier",email_authorized_phone:"+201666666666",digest:"s".repeat(64) }, "POST",
    { accepted:true,revision:1,policyVersions:versions }, 1001);
  assert.equal(blocked.status,409);
  assert.equal(blocked.body.error,"draft_conflict");
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber WHERE role='supplier'").get().n,0);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(),[]);
});
