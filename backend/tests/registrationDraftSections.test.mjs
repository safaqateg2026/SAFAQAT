import assert from "node:assert/strict";
import test from "node:test";
import { registrationDraft } from "../registrationDraft.mjs";
import { createApprovedDistricts } from "../registrationCatalogs.mjs";
import activities from "../../shared/businessActivities.json" with { type: "json" };
import { databaseForTest } from "./sqliteAdapter.mjs";

const now = 1795996800;
const [governorateCode, districts] = createApprovedDistricts().entries().next().value;
const [districtCode] = districts;
const address = { governorateCode, districtCode, address: "10 Example Street", locationSource: "manual" };

function draftFor(t, role) {
  const { database } = databaseForTest(t);
  const proof = { verified_subject: "subject", verified_email: "account@example.test",
    registration_role: role, draftScope: "browser-a", email_authorized_phone: "+201012345678" };
  return {
    read: (override = {}) => registrationDraft(database, { ...proof, ...override }, "GET", null, now),
    save: (fields, revision, confirm, override = {}) => registrationDraft(database,
      { ...proof, ...override }, "POST", { fields, revision, confirm, step: 3, scope: "browser-a" }, now),
  };
}

test("manual location requires an approved locality and full address and persists without coordinates", async t => {
  const { read, save } = draftFor(t, "consumer");
  for (const invalid of [{ districtCode: "wrong" }, { address: " " }, { latitude: "0", longitude: "0" }]) {
    assert.equal((await save({ ...address, ...invalid }, 0, "location")).error, "invalid_section");
  }
  assert.equal((await save(address, 0, "location", { email_authorized_phone: null })).error, "invalid_section");
  assert.deepEqual((await save(address, 0, "location")).confirmations, ["location"]);
  assert.equal((await save(address, 0, "location")).error, "draft_conflict");
  const reloaded = await read({ draftScope: "browser-b" });
  assert.deepEqual(reloaded.fields, address);
  assert.deepEqual(reloaded.confirmations, ["location"]);
  assert.deepEqual((await read({ verified_subject: "another" })).fields, {});
  assert.deepEqual((await read({ email_authorized_phone: "+201112345678" })).confirmations, []);
  await save({ ...address, address: "11 Example Street" }, 1);
  assert.deepEqual((await read()).confirmations, []);
});

test("device and map coordinates retain their source and require the appropriate metadata", async t => {
  const { read, save } = draftFor(t, "courier");
  const point = { ...address, latitude: "30.43", longitude: "31.27" };
  const device = { ...point, locationSource: "device", locationAccuracy: "9.75", locationTimestamp: String(now * 1000) };
  assert.equal((await save({ ...device, locationAccuracy: "75" }, 0, "location")).error, "invalid_section");
  assert.equal((await save({ ...device, locationTimestamp: String((now - 301) * 1000) }, 0, "location")).error, "stale_location");
  assert.deepEqual((await save(device, 0, "location")).confirmations, ["location"]);
  assert.deepEqual((await read()).fields, device);
  assert.deepEqual((await save({ ...point, locationSource: "map" }, 1, "location")).confirmations, ["location"]);
  assert.equal((await read()).fields.locationAccuracy, undefined);
});

for (const role of ["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"]) {
  test(`${role} confirms only supported sections and never bypasses unavailable gates`, async t => {
    const { read, save } = draftFor(t, role);
    const selected = {};
    const confirm = async (section, fields) => {
      Object.assign(selected, fields);
      const { revision } = await read();
      assert.ok((await save(selected, revision, section)).confirmations.includes(section));
    };
    if (["consumer", "merchant", "supplier", "courier"].includes(role)) {
      assert.equal((await save({ fullName: "Example", consumerBirthDate: "2026-11-01" }, 0, "basics")).error, "invalid_section");
      await confirm("basics", { fullName: "Example Subscriber", consumerBirthDate: "1980-04-10" });
    } else {
      await confirm("basics", { fullName: "Example Subscriber" });
    }
    if (["merchant", "supplier"].includes(role)) {
      const [activity] = activities[role === "merchant" ? "retailer" : role];
      await confirm("business", { businessName: "Example", activityCode: activity.id, premisesAddress: "Example street" });
      await confirm("optional", {});
    }
    if (role === "courier") {
      assert.equal((await save({ vehicleType: "car" }, 0, "vehicle")).error, "invalid_section");
      await confirm("vehicle", { vehicleType: "bicycle" });
    }
    const { revision } = await read();
    for (const section of ["identity", "licenses", "coverage", "policies"]) {
      assert.equal((await save(selected, revision, section)).error, "invalid_section");
    }
    await confirm("location", address);
    const restored = await read();
    assert.ok(restored.confirmations.includes("basics"));
    assert.ok(restored.confirmations.includes("location"));
    assert.equal(restored.fields.fullName, "Example Subscriber");
  });
}
