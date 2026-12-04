import { isAdultRegistrationNonce } from "./googleRegistration.mjs";
import { registrationDraft } from "./registrationDraft.mjs";
import { prepareSessionClaim } from "./sessions.mjs";
import { writeSessionCookie } from "./sessionCookie.mjs";

const accountPolicies = ["terms", "privacy"];
const commercialPolicies = [...accountPolicies, "commission", "sales", "delivery"];
const requiredSections = {
  consumer: ["basics", "location"],
  merchant: ["basics", "business", "location"],
  supplier: ["basics", "business", "location"],
  courier: ["basics", "vehicle", "location"],
  sales_representative: ["basics", "location"],
  factory: ["basics", "business", "location"],
};
const databaseRoles = {
  consumer: "consumer", merchant: "retailer", supplier: "supplier", courier: "courier",
  sales_representative: "consumer", factory: "consumer",
};
const submissionRoles = {
  consumer: "consumer", merchant: "merchant", supplier: "consumer", courier: "consumer",
  sales_representative: "consumer", factory: "consumer",
};

function sameStringFields(left, right) {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) =>
    key === rightKeys[index] && left[key] === right[key]);
}

export function approvedVersions(env) {
  if (env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED !== "true") return null;
  const accountOnly = env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true";
  if (accountOnly && (env.GOOGLE_REGISTRATION_REQUIRED !== "true" ||
      env.PAYMENTS_ENABLED === "true" || env.DELIVERY_ENABLED === "true")) return null;
  const policies = accountOnly ? accountPolicies : commercialPolicies;
  try {
    const versions = JSON.parse(env.GOOGLE_REGISTRATION_POLICY_VERSIONS);
    if (!versions || Object.keys(versions).length !== policies.length ||
        !policies.every(key => typeof versions[key] === "string" && /^[a-zA-Z0-9._-]{1,80}$/.test(versions[key]))) return null;
    return Object.fromEntries(policies.map(key => [key, versions[key]]));
  } catch {
    return null;
  }
}

export async function googleRegistrationSubmission(env, proof, method, input, now) {
  const db = env.DB;
  const subject = proof.verified_subject;
  const email = proof.verified_email.toLowerCase();
  const role = proof.registration_role;
  const accountOnly = env.GOOGLE_ACCOUNT_ONLY_REGISTRATION === "true";
  const versions = approvedVersions(env);
  if (accountOnly && proof.auth_method === "email") return { status: 401, body: { error: "google_verification_required" } };
  if (!versions) return { status: 503, body: { error: "registration_disabled" } };

  async function receipt() {
    const row = await db.prepare(`
      SELECT submission.id, COALESCE(submission.account_role, registered.role,
          CASE submission.role WHEN 'merchant' THEN 'merchant' ELSE 'consumer' END) AS account_role,
        submission.role, submission.accepted_at, submission.subscriber_id,
        submission.draft_revision, submission.confirmed_fields, submission.policy_versions,
        submission.phone_authorized_at, subscriber.state, membership.membership_number
      FROM subscriber_google_registration_submission AS submission
      LEFT JOIN subscriber ON subscriber.id = submission.subscriber_id
      LEFT JOIN subscriber_registered_role AS registered ON registered.subscriber_id = submission.subscriber_id
      LEFT JOIN subscriber_membership_identity AS membership ON membership.subscriber_id = subscriber.id
      WHERE submission.subject = ?1 AND submission.email = ?2
    `).bind(subject, email).first();
    return row && {
      id: row.id, role: row.account_role, submissionRole: row.role, acceptedAt: row.accepted_at,
      state: row.state ?? "pending_review", subscriberId: row.subscriber_id ?? undefined,
      membershipNumber: row.membership_number ?? undefined,
      draftRevision: row.draft_revision, confirmedFields: row.confirmed_fields,
      policyVersions: row.policy_versions, phoneAuthorizedAt: row.phone_authorized_at,
    };
  }

  const existing = await receipt();
  const publicReceipt = value => ({ id:value.id, role:value.role, acceptedAt:value.acceptedAt,
    state:value.state, subscriberId:value.subscriberId, membershipNumber:value.membershipNumber });
  if (proof.subscriber_id && (!existing || existing.subscriberId !== proof.subscriber_id)) {
    return { status: 409, body: { error: "existing_account" } };
  }
  if (existing?.subscriberId) {
    return { status: 200, body: { submission: publicReceipt(existing) } };
  }
  if (accountOnly && !isAdultRegistrationNonce(proof.nonce)) {
    return { status: 403, body: { error: "adult_confirmation_required" } };
  }
  const sections = Object.hasOwn(requiredSections, role) ? requiredSections[role] : null;
  if (!sections) return { status: 422, body: { error: "role_requirements_unavailable" } };
  if (method === "GET") return { status: 200, body: { policyVersions: versions } };
  if (!input || input.accepted !== true || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    return { status: 400, body: { error: "invalid_submission" } };
  }
  // The age assertion is collected with Terms acceptance, then bound to accepted_at.
  // No age prompt is needed before Google sign-in or phone verification.
  if (accountOnly && input.ageEligible !== true) {
    return { status: 403, body: { error: "adult_confirmation_required" } };
  }
  const policies = Object.keys(versions);
  if (Object.keys(input.policyVersions ?? {}).length !== policies.length ||
      !policies.every(key => input.policyVersions[key] === versions[key])) {
    return { status: 409, body: { error: "policy_versions_changed" } };
  }
  if (!proof.email_authorized_phone) return { status: 422, body: { error: "phone_authorization_required" } };
  const draft = await registrationDraft(db, proof, "GET", null, now);
  if (draft.revision !== input.revision) return { status: 409, body: { error: "draft_conflict" } };
  const missing = sections.filter(section => !draft.confirmations.includes(section));
  if (missing.length) return { status: 422, body: { error: "required_sections_missing", missing } };

  const fields = draft.fields;
  const hasCoordinates = fields.latitude !== undefined && fields.latitude !== "" &&
    fields.longitude !== undefined && fields.longitude !== "";
  if ((fields.latitude !== undefined && fields.latitude !== "" ||
       fields.longitude !== undefined && fields.longitude !== "") && !hasCoordinates) {
    return { status: 422, body: { error: "location_coordinates_incomplete" } };
  }
  if (existing) {
    const { _confirmations: existingConfirmations, ...existingFields } = JSON.parse(existing.confirmedFields);
    const authorizedPhone = await db.prepare(`
      SELECT authorized_at FROM subscriber_pending_email_phone WHERE subject = ?1 AND email = ?2 AND phone = ?3
    `).bind(subject, email, proof.email_authorized_phone).first();
    const versionsMatch = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(existing.policyVersions)).sort())) ===
      JSON.stringify(Object.fromEntries(Object.entries(versions).sort()));
    if (existing.role !== role || existing.submissionRole !== submissionRoles[role] || existing.draftRevision !== draft.revision ||
        existing.phoneAuthorizedAt !== authorizedPhone?.authorized_at ||
        !sameStringFields(existingFields, fields) || !versionsMatch ||
        !existingConfirmations || sections.some(section => existingConfirmations[section] !== proof.email_authorized_phone)) {
      return { status: 409, body: { error: "existing_submission_conflict" } };
    }
  }
  const databaseRole = databaseRoles[role];
  const submissionRole = submissionRoles[role];
  const subscriberId = crypto.randomUUID();
  const submissionId = existing?.id ?? crypto.randomUUID();
  const policyEntries = Object.entries(versions).map(([policy, version]) => [
    policy === "sales" ? "sales_purchase" : policy, version,
  ]);
  const statements = [
    db.prepare(`
      INSERT INTO subscriber_google_registration_submission
        (id, subject, email, phone, role, draft_revision, confirmed_fields, policy_versions, phone_authorized_at, accepted_at, account_role, auth_method, account_only)
      SELECT ?1, ?2, ?3, phone.phone, ?4, draft.revision, draft.fields, ?8, phone.authorized_at, ?9, ?10, ?11, ?12
      FROM subscriber_registration_draft AS draft
      JOIN subscriber_pending_email_phone AS phone ON phone.subject = draft.subject AND phone.email = draft.email
      JOIN subscriber_google_flow AS flow ON flow.browser_digest = ?7 AND flow.verified_subject = draft.subject
        AND lower(flow.verified_email) = draft.email AND coalesce(flow.draft_role, flow.registration_role) = draft.role
      WHERE draft.subject = ?2 AND draft.email = ?3 AND draft.role = ?10 AND draft.revision = ?5
        AND phone.phone = ?6 AND flow.expires_at > ?9
      AND NOT EXISTS (SELECT 1 FROM subscriber_google_identity WHERE subject = ?2)
      AND NOT EXISTS (SELECT 1 FROM subscriber_email_identity WHERE subject = ?2)
        AND NOT EXISTS (SELECT 1 FROM subscriber WHERE phone = ?6 OR lower(email) = ?3)
      ON CONFLICT DO NOTHING RETURNING id
    `).bind(submissionId, subject, email, submissionRole, draft.revision, proof.email_authorized_phone,
      proof.digest, JSON.stringify(versions), now, role, proof.auth_method ?? "google",
      Number(accountOnly)),
    db.prepare(`
      INSERT INTO subscriber
        (id, role, phone, email, full_name, birth_date,
         governorate_code, district_code, address, latitude, longitude, created_at)
      SELECT ?1, ?2, submission.phone, submission.email, json_extract(submission.confirmed_fields, '$.fullName'),
        json_extract(submission.confirmed_fields, '$.consumerBirthDate'),
        json_extract(submission.confirmed_fields, '$.governorateCode'),
        json_extract(submission.confirmed_fields, '$.districtCode'),
        json_extract(submission.confirmed_fields, '$.address'),
        CASE WHEN json_extract(submission.confirmed_fields, '$.latitude') IS NULL OR
          json_extract(submission.confirmed_fields, '$.latitude') = '' THEN NULL
          ELSE CAST(json_extract(submission.confirmed_fields, '$.latitude') AS REAL) END,
        CASE WHEN json_extract(submission.confirmed_fields, '$.longitude') IS NULL OR
          json_extract(submission.confirmed_fields, '$.longitude') = '' THEN NULL
          ELSE CAST(json_extract(submission.confirmed_fields, '$.longitude') AS REAL) END,
        ?3
      FROM subscriber_google_registration_submission AS submission
      WHERE submission.id = ?4 AND submission.subscriber_id IS NULL
      RETURNING id
      `).bind(subscriberId, databaseRole, now, submissionId),
  ];
  statements.push(db.prepare(`
    INSERT INTO subscriber_registered_role(subscriber_id, role, registered_at)
    SELECT ?1, ?2, ?3 FROM subscriber_google_registration_submission
    WHERE id = ?4 AND subscriber_id IS NULL AND EXISTS (
      SELECT 1 FROM subscriber WHERE id = ?1 AND state = 'incomplete'
    ) ON CONFLICT DO NOTHING
  `).bind(subscriberId, role, now, submissionId));
  if (role === "merchant" || role === "supplier") {
    statements.push(db.prepare(`
      INSERT INTO subscriber_business(subscriber_id, name, activity_code, premises_address)
      SELECT ?1, json_extract(confirmed_fields, '$.businessName'),
        json_extract(confirmed_fields, '$.activityCode'), json_extract(confirmed_fields, '$.premisesAddress')
      FROM subscriber_google_registration_submission WHERE id = ?2
    `).bind(subscriberId, submissionId));
  }
  if (role === "merchant") {
    statements.push(db.prepare(`
      INSERT INTO retailer_directory_identity(retailer_id, search_code) VALUES (?1, ?1)
    `).bind(subscriberId));
  }
  if (role === "factory") {
    statements.push(db.prepare(`
      INSERT INTO subscriber_factory_profile(subscriber_id, business_name, premises_address)
      SELECT ?1, json_extract(confirmed_fields, '$.businessName'), json_extract(confirmed_fields, '$.premisesAddress')
      FROM subscriber_google_registration_submission
      WHERE id = ?2 AND account_role = 'factory'
    `).bind(subscriberId, submissionId));
  }
  if (databaseRole === "courier") {
    statements.push(db.prepare(`
      INSERT INTO subscriber_delivery(subscriber_id, vehicle_type, plate_number, plate_letters, plate_digits)
      SELECT ?1, json_extract(confirmed_fields, '$.vehicleType'),
        CASE WHEN json_extract(confirmed_fields, '$.vehicleType') = 'bicycle' THEN NULL ELSE
          trim(coalesce(json_extract(confirmed_fields, '$.plateLetters'), '') || ' ' ||
            coalesce(json_extract(confirmed_fields, '$.plateDigits'), '')) END,
        NULLIF(json_extract(confirmed_fields, '$.plateLetters'), ''),
        NULLIF(json_extract(confirmed_fields, '$.plateDigits'), '')
      FROM subscriber_google_registration_submission WHERE id = ?2 AND account_role = 'courier'
    `).bind(subscriberId, submissionId));
  }
  for (const [policy, version] of policyEntries) {
    statements.push(db.prepare(`
      INSERT INTO subscriber_policy_acceptance(subscriber_id, policy, version, accepted_at)
      SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (
        SELECT 1 FROM subscriber_google_registration_submission WHERE id = ?5
      ) ON CONFLICT DO NOTHING
    `).bind(subscriberId, policy, version, now, submissionId));
  }
  if (proof.auth_method === "email") {
    statements.push(db.prepare(`
      INSERT INTO subscriber_email_identity(subject, subscriber_id, email, verified_at)
      SELECT subject, ?1, email, phone_authorized_at FROM subscriber_google_registration_submission WHERE id = ?2
      ON CONFLICT DO NOTHING
    `).bind(subscriberId, submissionId));
  } else {
    statements.push(db.prepare(`
      INSERT INTO subscriber_google_identity(subject, subscriber_id, linked_at)
      SELECT subject, ?1, ?2 FROM subscriber_google_registration_submission WHERE id = ?3
      ON CONFLICT DO NOTHING
    `).bind(subscriberId, now, submissionId));
  }
  statements.push(db.prepare(`
    INSERT INTO subscriber_email_authorized_phone(subscriber_id, phone, authorized_at)
    SELECT ?1, phone, phone_authorized_at FROM subscriber_google_registration_submission WHERE id = ?2
    ON CONFLICT DO NOTHING
  `).bind(subscriberId, submissionId));
  statements.push(db.prepare(`
    INSERT INTO subscriber_audit_event(id, subscriber_id, actor_type, actor_id, event_type, occurred_at)
    SELECT ?1, ?2, 'subscriber', ?2, 'registered', ?3 FROM subscriber_google_registration_submission
    WHERE id = ?4
  `).bind(crypto.randomUUID(), subscriberId, now, submissionId));
  statements.push(db.prepare(`
    UPDATE subscriber SET phone_verified_at = submission.phone_authorized_at,
      email_verified_at = submission.phone_authorized_at
    FROM subscriber_google_registration_submission AS submission
    WHERE subscriber.id = ?1 AND submission.id = ?2 AND submission.subscriber_id IS NULL
      AND subscriber.state = 'incomplete'
    RETURNING subscriber.id
  `).bind(subscriberId, submissionId));
  statements.push(db.prepare(`
    UPDATE subscriber SET state = 'active'
    WHERE id = ?1 AND state = 'incomplete' AND phone_verified_at IS NOT NULL
      AND email_verified_at = phone_verified_at
      AND EXISTS (SELECT 1 FROM subscriber_email_authorized_phone AS authorized
        WHERE authorized.subscriber_id = subscriber.id AND authorized.phone = subscriber.phone
          AND authorized.authorized_at = subscriber.phone_verified_at)
    RETURNING id
  `).bind(subscriberId));
  const session = await prepareSessionClaim(db, {
    subscriberId, now, expiresAt: now + 3600, deviceLabel: "registration",
  });
  statements.push(session.statement);
  statements.push(db.prepare(`
    UPDATE subscriber_google_registration_submission SET subscriber_id = ?1
    WHERE id = ?2 AND EXISTS (SELECT 1 FROM subscriber WHERE id = ?1 AND state = 'active')
    RETURNING id
  `).bind(subscriberId, submissionId));

  let sessionCreated = false;
  try {
    const outcomes = await db.batch(statements);
    const sessionIndex = statements.indexOf(session.statement);
    sessionCreated = sessionIndex >= 0 && outcomes[sessionIndex]?.results?.length === 1;
  } catch (error) {
    if (!String(error?.message ?? "").includes("UNIQUE")) throw error;
  }
  const submission = await receipt();
  if (submission?.subscriberId) return { status: sessionCreated ? 201 : 200,
    body: { submission: publicReceipt(submission) },
    ...(sessionCreated && { sessionCookie: writeSessionCookie(session, now) }) };
  if (submission) return { status: 409, body: { error: "activation_requirements_not_met" } };
  return { status: 409, body: { error: "submission_conflict" } };

}
