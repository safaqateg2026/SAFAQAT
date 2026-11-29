import { isEligibleBirthDate } from "../shared/registrationRules.mjs";

const fieldLimits = {
  fullName: 150, businessName: 150, activityCode: 80, premisesAddress: 300,
  address: 300, governorateCode: 20, districtCode: 100, vehicleType: 15,
  consumerBirthDate: 10, basicConfirmed: 1, latitude: 30, longitude: 30, draftPhone: 10,
};

function allowedFields(role) {
  return Object.keys(fieldLimits).filter(key => {
    if (["businessName", "activityCode", "premisesAddress"].includes(key)) return ["merchant", "supplier"].includes(role);
    if (["fullName", "consumerBirthDate", "basicConfirmed"].includes(key)) return ["consumer", "merchant"].includes(role);
    if (key === "vehicleType") return role === "courier";
    return true;
  });
}

export async function registrationDraft(db, proof, method, input, now) {
  const { verified_subject: subject, verified_email: email, registration_role: role } = proof;
  if (!role || proof.subscriber_id) return null;
  const args = [subject, email.toLowerCase(), role];
  if (method === "GET") {
    const row = await db.prepare(`
      SELECT fields, step, revision FROM subscriber_registration_draft
      WHERE subject = ?1 AND email = ?2 AND role = ?3
    `).bind(...args).first();
    return row ? { ...row, role, scope: proof.draftScope, fields: JSON.parse(row.fields) } : { role, scope: proof.draftScope, fields: {}, step: 1, revision: 0 };
  }

  if (input?.scope !== proof.draftScope) return { error: "draft_conflict" };
  const maximumStep = ["merchant", "supplier"].includes(role) ? 7 : role === "courier" ? 6 : 5;
  if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0 ||
      !Number.isInteger(input.step) || input.step < 1 || input.step > maximumStep ||
      !input.fields || typeof input.fields !== "object" || Array.isArray(input.fields)) return { error: "invalid_draft" };
  const allowed = allowedFields(role);
  const fields = {};
  for (const [key, value] of Object.entries(input.fields)) {
    if (!allowed.includes(key) || typeof value !== "string" || value.length > fieldLimits[key]) return { error: "invalid_draft" };
    if (key === "draftPhone" && !/^[0-9]{0,10}$/.test(value)) return { error: "invalid_draft" };
    fields[key] = value;
  }
  if (fields.basicConfirmed) {
    if (fields.basicConfirmed !== "1" ||
        !proof.email_authorized_phone ||
        !fields.fullName?.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(fields.consumerBirthDate || "")) {
      return { error: "invalid_draft" };
    }
    const [year, month, day] =
      fields.consumerBirthDate.split("-").map(Number);
    if (!isEligibleBirthDate(
      role === "merchant" ? "retailer" : "consumer",
      year, month, day
    )) return { error: "invalid_draft" };
  }

  const step = Math.min(input.step, proof.email_authorized_phone ? maximumStep : 2);
  const row = await db.prepare(`
    INSERT INTO subscriber_registration_draft(subject, email, role, fields, step, revision, updated_at)
    SELECT ?1, ?2, ?3, ?4, ?5, 1, ?7 WHERE ?6 = 0 OR EXISTS (
      SELECT 1 FROM subscriber_registration_draft WHERE subject = ?1 AND email = ?2 AND role = ?3
    )
    ON CONFLICT(subject, email, role) DO UPDATE SET
      fields = excluded.fields, step = excluded.step, revision = revision + 1, updated_at = excluded.updated_at
    WHERE revision = ?6 RETURNING revision, step
  `).bind(...args, JSON.stringify(fields), step, input.revision, now).first();
  return row ?? { error: "draft_conflict" };
}
