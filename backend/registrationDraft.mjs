import { isAdultRegistrationNonce } from "./googleRegistration.mjs";
import { createApprovedDistricts } from "./registrationCatalogs.mjs";
import { isApprovedBusinessActivity } from "./businessActivities.mjs";
import { getEgyptToday, validatePlate, isEligibleBirthDate } from "../shared/registrationRules.mjs";

const fieldLimits = {
  fullName: 150, businessName: 150, activityCode: 80, premisesAddress: 300,
  address: 300, governorateCode: 20, districtCode: 100, vehicleType: 15,
  consumerBirthDate: 10, latitude: 30, longitude: 30, draftPhone: 10,
  locationSource: 6, locationAccuracy: 30, locationTimestamp: 16, plateLetters: 16, plateDigits: 16,
};

function allowedFields(role) {
  return Object.keys(fieldLimits).filter(key => {
    if (["businessName", "premisesAddress"].includes(key)) return ["merchant", "supplier", "factory"].includes(role);
    if (key === "activityCode") return ["merchant", "supplier"].includes(role);
    if (key === "fullName") return true;
    if (key === "consumerBirthDate") return ["consumer", "merchant", "supplier", "courier"].includes(role);
    if (["vehicleType", "plateLetters", "plateDigits"].includes(key)) return role === "courier";
    return true;
  });
}

const districts = createApprovedDistricts();
const sectionFields = {
  basics: ["fullName", "consumerBirthDate"],
  business: ["businessName", "activityCode", "premisesAddress"],
  vehicle: ["vehicleType", "plateLetters", "plateDigits"],
  location: ["governorateCode", "districtCode", "address", "locationSource",
    "latitude", "longitude", "locationAccuracy", "locationTimestamp"],
  optional: [],
};

function validSection(section, fields, role, now, adultOnly) {
  switch (section) {
    case "basics":
      if (!Boolean(fields.fullName?.trim())) return false;
      if (["sales_representative", "factory"].includes(role)) return true;
      return /^\d{4}-\d{2}-\d{2}$/.test(fields.consumerBirthDate ?? "") &&
        isEligibleBirthDate(role === "merchant" || (adultOnly && role === "consumer") ? "retailer" : role,
          ...fields.consumerBirthDate.split("-").map(Number), getEgyptToday(new Date(now * 1000)));
    case "business":
      if (role === "factory") return Boolean(fields.businessName?.trim()) && Boolean(fields.premisesAddress?.trim());
      return ["merchant", "supplier"].includes(role) && Boolean(fields.businessName?.trim()) &&
        Boolean(fields.premisesAddress?.trim()) &&
        isApprovedBusinessActivity(role === "merchant" ? "retailer" : role, fields.activityCode);
    case "vehicle":
      return role === "courier" && ["rider", "car", "truck", "bicycle"].includes(fields.vehicleType) &&
        validatePlate(fields.plateLetters ?? "", fields.plateDigits ?? "", fields.vehicleType);
    case "location": {
      if (!["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"].includes(role) ||
          !districts.get(fields.governorateCode)?.has(fields.districtCode) || !fields.address?.trim()) return false;
      const { locationSource, latitude, longitude, locationAccuracy, locationTimestamp } = fields;
      if (locationSource === "manual") return !latitude && !longitude && !locationAccuracy && !locationTimestamp;
      if (!latitude?.trim() || !longitude?.trim() || !Number.isFinite(Number(latitude)) ||
          !Number.isFinite(Number(longitude)) || Math.abs(Number(latitude)) > 90 ||
          Math.abs(Number(longitude)) > 180) return false;
      if (locationSource === "map") return !locationAccuracy && !locationTimestamp;
      const timestamp = Number(locationTimestamp);
      const accuracy = Number(locationAccuracy);
      return locationSource === "device" && Number.isSafeInteger(timestamp) &&
        timestamp > 0 && timestamp <= (now + 60) * 1000 &&
        Number.isFinite(accuracy) && accuracy > 0 && accuracy <= 50;
    }
    case "optional":
      return ["merchant", "supplier"].includes(role);
    default:
      return false;
  }
}

export async function registrationDraft(db, proof, method, input, now) {
  const { verified_subject: subject, verified_email: email, registration_role: role } = proof;
  if (!role) return null;
  if (proof.subscriber_id && method !== "GET") return { error: "registration_complete" };
  const args = [subject, email.toLowerCase(), role];
  const row = await db.prepare(`
      SELECT fields, step, revision FROM subscriber_registration_draft
      WHERE subject = ?1 AND email = ?2 AND role = ?3
    `).bind(...args).first();
  const previous = row ? JSON.parse(row.fields) : {};
  const { _confirmations = {}, basicConfirmed: legacyBasic, ...previousFields } = previous;
  const phone = proof.email_authorized_phone;
  const adultOnly = isAdultRegistrationNonce(proof.nonce);
  const confirmations = Object.fromEntries(Object.entries(_confirmations)
    .filter(([section, authorizedPhone]) => phone && authorizedPhone === phone &&
      (!adultOnly || section !== "basics" || validSection("basics", previousFields, role, now, adultOnly))));
  if (phone && legacyBasic === "1" && validSection("basics", previousFields, role, now, adultOnly)) {
    confirmations.basics = phone;
  }
  if (method === "GET") {
    return { role, scope: proof.draftScope, fields: previousFields,
      confirmations: Object.keys(confirmations), step: row?.step ?? 1, revision: row?.revision ?? 0 };
  }

  if (input?.scope !== proof.draftScope) return { error: "draft_conflict" };
  const maximumStep = ["merchant", "supplier"].includes(role) ? 7 :
    ["courier", "factory"].includes(role) ? 6 : 5;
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
  // Keep legacy draft data that the simplified flow no longer collects.
  // Clients cannot add or change this field for roles where it is not accepted.
  if (!allowed.includes("consumerBirthDate") && previousFields.consumerBirthDate &&
      !Object.hasOwn(input.fields, "consumerBirthDate")) {
    fields.consumerBirthDate = previousFields.consumerBirthDate;
  }
  for (const section of Object.keys(confirmations)) {
    if (sectionFields[section]?.some(key => (previousFields[key] ?? "") !== (fields[key] ?? ""))) {
      delete confirmations[section];
    }
  }
  if (input.confirm !== undefined) {
    if (!phone || !validSection(input.confirm, fields, role, now, adultOnly)) return { error: "invalid_section" };
    if (input.confirm === "location" && fields.locationSource === "device" &&
        !confirmations.location && Number(fields.locationTimestamp) < (now - 300) * 1000) {
      return { error: "stale_location" };
    }
    confirmations[input.confirm] = phone;
  }

  const step = Math.min(input.step, proof.email_authorized_phone ? maximumStep : 2);
  const saved = await db.prepare(`
    INSERT INTO subscriber_registration_draft(subject, email, role, fields, step, revision, updated_at)
    SELECT ?1, ?2, ?3, ?4, ?5, 1, ?7 WHERE ?6 = 0 OR EXISTS (
      SELECT 1 FROM subscriber_registration_draft WHERE subject = ?1 AND email = ?2 AND role = ?3
    )
    ON CONFLICT(subject, email, role) DO UPDATE SET
      fields = excluded.fields, step = excluded.step, revision = revision + 1, updated_at = excluded.updated_at
    WHERE revision = ?6 RETURNING revision, step
  `).bind(...args, JSON.stringify({ ...fields, _confirmations: confirmations }), step, input.revision, now).first();
  if (!saved) return { error: "draft_conflict" };
  return input.confirm ? { ...saved, confirmations: Object.keys(confirmations) } : saved;
}
