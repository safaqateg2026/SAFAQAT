import { registrationDraft } from "./registrationDraft.mjs";

const policies = ["terms", "privacy", "commission", "sales", "delivery"];
const requiredSections = {
  consumer: ["basics", "location"],
  merchant: ["basics", "business", "location"],
};

export function approvedVersions(env) {
  if (env.GOOGLE_REGISTRATION_SUBMISSION_ENABLED !== "true") return null;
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
  const versions = approvedVersions(env);
  if (!versions) return { status: 503, body: { error: "registration_disabled" } };
  if (proof.subscriber_id) return { status: 409, body: { error: "existing_account" } };

  async function receipt() {
    const row = await db.prepare(`
      SELECT id, role, accepted_at FROM subscriber_google_registration_submission
      WHERE subject = ?1 AND email = ?2
    `).bind(subject, email).first();
    return row && { id: row.id, role: row.role, acceptedAt: row.accepted_at, state: "pending_review" };
  }

  const existing = await receipt();
  if (existing) return { status: 200, body: { submission: existing } };
  const sections = Object.hasOwn(requiredSections, role) ? requiredSections[role] : null;
  if (!sections) return { status: 422, body: { error: "role_requirements_unavailable" } };
  if (method === "GET") return { status: 200, body: { policyVersions: versions } };
  if (!input || input.accepted !== true || !Number.isSafeInteger(input.revision) || input.revision < 1) {
    return { status: 400, body: { error: "invalid_submission" } };
  }
  if (Object.keys(input.policyVersions ?? {}).length !== policies.length ||
      !policies.every(key => input.policyVersions[key] === versions[key])) {
    return { status: 409, body: { error: "policy_versions_changed" } };
  }
  if (!proof.email_authorized_phone) return { status: 422, body: { error: "phone_authorization_required" } };
  const draft = await registrationDraft(db, proof, "GET", null, now);
  if (draft.revision !== input.revision) return { status: 409, body: { error: "draft_conflict" } };
  const missing = sections.filter(section => !draft.confirmations.includes(section));
  if (missing.length) return { status: 422, body: { error: "required_sections_missing", missing } };

  const id = crypto.randomUUID();
  const inserted = await db.prepare(`
    INSERT INTO subscriber_google_registration_submission
      (id, subject, email, phone, role, draft_revision, confirmed_fields, policy_versions, phone_authorized_at, accepted_at)
    SELECT ?1, ?2, ?3, phone.phone, ?4, draft.revision, draft.fields, ?8, phone.authorized_at, ?9
    FROM subscriber_registration_draft AS draft
    JOIN subscriber_pending_email_phone AS phone ON phone.subject = draft.subject AND phone.email = draft.email
    JOIN subscriber_google_flow AS flow ON flow.browser_digest = ?7 AND flow.verified_subject = draft.subject
      AND lower(flow.verified_email) = draft.email AND coalesce(flow.draft_role, flow.registration_role) = draft.role
    WHERE draft.subject = ?2 AND draft.email = ?3 AND draft.role = ?4 AND draft.revision = ?5
      AND phone.phone = ?6 AND flow.expires_at > ?9
      AND NOT EXISTS (SELECT 1 FROM subscriber_google_identity WHERE subject = ?2)
      AND NOT EXISTS (SELECT 1 FROM subscriber WHERE phone = ?6 OR lower(email) = ?3)
    ON CONFLICT DO NOTHING RETURNING id
  `).bind(id, subject, email, role, draft.revision, proof.email_authorized_phone,
    proof.digest, JSON.stringify(versions), now).first();

  const submission = await receipt();
  if (submission) return { status: inserted ? 201 : 200, body: { submission } };
  return { status: 409, body: { error: "submission_conflict" } };
}
