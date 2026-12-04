import assert from "node:assert/strict";
import test from "node:test";
import { googleAuthConfigured } from "../googleAuthApi.mjs";
import { adultRegistrationNoncePrefix } from "../googleRegistration.mjs";
import { googleRegistrationSubmission } from "../googleRegistrationSubmission.mjs";
import { createApprovedDistricts } from "../registrationCatalogs.mjs";
import { registrationDraft } from "../registrationDraft.mjs";
import activities from "../../shared/businessActivities.json" with { type: "json" };
import { databaseForTest } from "./sqliteAdapter.mjs";

const now = 1_900_000_000;
const policyVersions = { terms: "approved-1", privacy: "approved-1", commission: "approved-1", sales: "approved-1", delivery: "approved-1" };
const [governorateCode, areas] = createApprovedDistricts().entries().next().value;
const districtCode = areas.values().next().value;

function accountFor(role, suffix) {
  const phone = `+201${String(200_000_000 + suffix).padStart(9, "0")}`;
  const business = role === "merchant" || role === "supplier" || role === "factory";
  return {
    subject: `verified-subject-${role}`,
    email: `${role}@example.test`,
    phone,
    role,
    digest: String(suffix).padStart(64, "0"),
    fields: {
      fullName: `Test ${role}`,
      ...(role !== "sales_representative" && role !== "factory" ? { consumerBirthDate: "1980-04-10" } : {}),
      ...(business ? { businessName: `${role} business`, premisesAddress: "Manual premises address" } : {}),
      ...(role === "merchant" ? { activityCode: activities.retailer[0].id } : {}),
      ...(role === "supplier" ? { activityCode: activities.supplier[0].id } : {}),
      ...(role === "courier" ? { vehicleType: "bicycle" } : {}),
      governorateCode,
      districtCode,
      address: `Manual address ${role}`,
      locationSource: "manual",
      _confirmations: {
        basics: phone,
        ...(role === "merchant" || role === "supplier" || role === "factory" ? { business: phone } : {}),
        ...(role === "courier" ? { vehicle: phone } : {}),
        location: phone,
      },
    },
  };
}

async function verifySixRoleActivation(t, acceptedPolicies, flags = {}) {
  const { database, sql } = databaseForTest(t);
  const env = {
    DB: database,
    GOOGLE_REGISTRATION_SUBMISSION_ENABLED: "true",
    GOOGLE_REGISTRATION_POLICY_VERSIONS: JSON.stringify(acceptedPolicies),
    ...flags,
  };

  for (const [index, role] of ["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"].entries()) {
    const account = accountFor(role, index + 1);
    const legacyFlowRole = role === "merchant" ? "merchant" : "consumer";
    const nonce = flags.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" ? adultRegistrationNoncePrefix + "test" : "nonce";
    sql.prepare(`INSERT INTO subscriber_google_flow
      (browser_digest,state_digest,nonce,verified_subject,verified_email,expires_at,registration_role,draft_role)
      VALUES(?,?,?,?,?,?,?,?)`).run(account.digest, account.digest, nonce, account.subject,
        account.email, now + 1_800, legacyFlowRole, role);
    sql.prepare(`INSERT INTO subscriber_pending_email_phone(subject,email,phone,authorized_at)
      VALUES(?,?,?,?)`).run(account.subject, account.email, account.phone, now - 5);
    sql.prepare(`INSERT INTO subscriber_registration_draft(subject,email,role,fields,step,revision,updated_at)
      VALUES(?,?,?,?,7,1,?)`).run(account.subject, account.email, role, JSON.stringify(account.fields), now - 5);

    const proof = {
      verified_subject: account.subject,
      verified_email: account.email,
      registration_role: role,
      email_authorized_phone: account.phone,
      digest: account.digest,
      nonce,
    };
    const input = { accepted: true, revision: 1, policyVersions: acceptedPolicies,
      ...(flags.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true" ? { ageEligible: true } : {}) };
    if (flags.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true") {
      const noTermsAge = await googleRegistrationSubmission(env, proof, "POST",
        { accepted: true, revision: 1, policyVersions: acceptedPolicies }, now);
      assert.equal(noTermsAge.body.error, "adult_confirmation_required");
      const missingAge = await googleRegistrationSubmission(env, { ...proof, nonce: "legacy" }, "POST", input, now);
      assert.equal(missingAge.body.error, "adult_confirmation_required");
      if (role === "consumer") {
        sql.prepare("UPDATE subscriber_registration_draft SET fields=? WHERE subject=?")
          .run(JSON.stringify({ ...account.fields, consumerBirthDate: "2013-01-01" }), account.subject);
        assert.equal((await googleRegistrationSubmission(env, proof, "POST", input, now)).body.error, "required_sections_missing");
        sql.prepare("UPDATE subscriber_registration_draft SET fields=? WHERE subject=?")
          .run(JSON.stringify(account.fields), account.subject);
      }
    }
    const result = await googleRegistrationSubmission(env, proof, "POST", input, now);
    assert.equal(result.status, 201, `${role}: ${JSON.stringify(result.body)}`);
    assert.equal(result.body.submission.role, role);
    assert.equal(result.body.submission.state, "active");
    assert.match(result.body.submission.membershipNumber, /^SFQ-[0-9A-F]{16}$/);

    const subscriber = sql.prepare(`SELECT id,role,state,birth_date,latitude,longitude,phone_verified_at,email_verified_at
      FROM subscriber WHERE email=?`).get(account.email);
    const expectedBaseRole = role === "merchant" ? "retailer" :
      role === "supplier" ? "supplier" : role === "courier" ? "courier" : "consumer";
    assert.equal(subscriber.role, expectedBaseRole);
    assert.equal(subscriber.state, "active");
    assert.equal(subscriber.latitude, null);
    assert.equal(subscriber.longitude, null);
    assert.equal(subscriber.phone_verified_at, now - 5);
    assert.equal(subscriber.email_verified_at, now - 5);
    assert.equal(sql.prepare("SELECT role FROM subscriber_registered_role WHERE subscriber_id=?").get(subscriber.id).role, role);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_membership_identity WHERE subscriber_id=?").get(subscriber.id).n, 1);
    assert.deepEqual(
      sql.prepare("SELECT policy FROM subscriber_policy_acceptance WHERE subscriber_id=? ORDER BY policy")
        .all(subscriber.id).map(item => item.policy),
      Object.keys(acceptedPolicies).map(policy => policy === "sales" ? "sales_purchase" : policy).sort(),
    );
    assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_archive_document WHERE subscriber_id=?").get(subscriber.id).n, 0);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber_audit_event WHERE subscriber_id=? AND event_type='registered'").get(subscriber.id).n, 1);
    if (role === "factory") assert.equal(sql.prepare("SELECT business_name FROM subscriber_factory_profile WHERE subscriber_id=?").get(subscriber.id).business_name, "factory business");
    if (role === "merchant" || role === "supplier") assert.ok(sql.prepare("SELECT 1 FROM subscriber_business WHERE subscriber_id=?").get(subscriber.id));
    if (role === "courier") assert.equal(sql.prepare("SELECT vehicle_type FROM subscriber_delivery WHERE subscriber_id=?").get(subscriber.id).vehicle_type, "bicycle");

    const recovered = await googleRegistrationSubmission(env, proof, "GET", null, now + 10);
    assert.equal(recovered.body.submission.role, role);
    assert.equal(recovered.body.submission.membershipNumber, result.body.submission.membershipNumber);
    const duplicate = await googleRegistrationSubmission(env, proof, "POST", input, now + 10);
    assert.equal(duplicate.status, 200);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber WHERE email=?").get(account.email).n, 1);
    const restoredDraft = await registrationDraft(database,
      { ...proof, subscriber_id: subscriber.id, draftScope: "authenticated-device" }, "GET", null, now + 10);
    assert.equal(restoredDraft.role, role);
    assert.ok(restoredDraft.confirmations.includes("basics"));
    assert.ok(restoredDraft.confirmations.includes("location"));
    assert.equal(restoredDraft.fields.fullName, account.fields.fullName);
    assert.equal((await registrationDraft(database,
      { ...proof, subscriber_id: subscriber.id, draftScope: "authenticated-device" }, "POST", {}, now + 10)).error,
    "registration_complete");
  }
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(), []);
  return { env, sql };
}

test("all six simplified roles activate once after Google, email OTP, and required sections", async t => {
  await verifySixRoleActivation(t, policyVersions);
});

test("account-only registration issues membership for all six roles without recording commercial policy acceptance", async t => {
  const { env, sql } = await verifySixRoleActivation(t, { terms: "accounts-test", privacy: "privacy-test" }, {
    GOOGLE_ACCOUNT_ONLY_REGISTRATION: "true",
    GOOGLE_REGISTRATION_REQUIRED: "true",
  });
  const auth = { ...env, GOOGLE_AUTH_ENABLED: "true", GOOGLE_PENDING_ENROLLMENT_ENABLED: "true",
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "synthetic-secret-value" };
  assert.ok(googleAuthConfigured(auth));
  assert.equal(googleAuthConfigured({ ...auth, GOOGLE_REGISTRATION_POLICY_VERSIONS: "" }), false);
  assert.equal(googleAuthConfigured({ ...auth, PAYMENTS_ENABLED: "true" }), false);

  sql.exec(`INSERT INTO subscriber (id, role, phone, full_name, governorate_code, district_code, address, created_at)
    VALUES ('legacy-check', 'consumer', '+201000000077', 'Test', 'g', 'd', 'Test', 1);
    INSERT INTO subscriber_policy_acceptance VALUES ('legacy-check', 'terms', 'accounts-test', 1),
      ('legacy-check', 'privacy', 'privacy-test', 1);`);
  assert.throws(() => sql.exec("UPDATE subscriber SET state = 'active', phone_verified_at=1 WHERE id='legacy-check'"),
    /required policy acceptances are missing/);
});

test("simplified completion still requires every confirmed section, email phone authorization, and approved policies", async t => {
  const { database, sql } = databaseForTest(t);
  const env = { DB: database, GOOGLE_REGISTRATION_SUBMISSION_ENABLED: "true",
    GOOGLE_REGISTRATION_POLICY_VERSIONS: JSON.stringify(policyVersions) };
  const account = accountFor("supplier", 40);
  sql.prepare(`INSERT INTO subscriber_google_flow
    (browser_digest,state_digest,nonce,verified_subject,verified_email,expires_at,registration_role,draft_role)
    VALUES(?,?,'nonce',?,?,?,'consumer','supplier')`).run(account.digest, account.digest,
      account.subject, account.email, now + 1_800);
  sql.prepare(`INSERT INTO subscriber_pending_email_phone VALUES(?,?,?,?)`)
    .run(account.subject, account.email, account.phone, now - 5);
  sql.prepare(`INSERT INTO subscriber_registration_draft VALUES(?,?,?,?,7,1,?)`)
    .run(account.subject, account.email, "supplier", JSON.stringify({ ...account.fields, _confirmations: { basics: account.phone, location: account.phone } }), now - 5);
  const proof = { verified_subject: account.subject, verified_email: account.email,
    registration_role: "supplier", email_authorized_phone: account.phone, digest: account.digest };
  const incomplete = await googleRegistrationSubmission(env, proof, "POST",
    { accepted: true, revision: 1, policyVersions }, now);
  assert.equal(incomplete.status, 422);
  assert.deepEqual(incomplete.body.missing, ["business"]);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber").get().n, 0);
  const noPhone = await googleRegistrationSubmission(env, { ...proof, email_authorized_phone: null }, "POST",
    { accepted: true, revision: 1, policyVersions }, now);
  assert.equal(noPhone.status, 422);
  const changedPolicy = await googleRegistrationSubmission(env, proof, "POST",
    { accepted: true, revision: 1, policyVersions: { ...policyVersions, terms: "unapproved" } }, now);
  assert.equal(changedPolicy.status, 409);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM subscriber").get().n, 0);
});
