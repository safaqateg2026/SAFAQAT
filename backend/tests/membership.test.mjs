import assert from "node:assert/strict";
import test from "node:test";
import { membershipProgress, recordControlledMembershipProgress } from "../membership.mjs";
import { createAccountApi } from "../accountApi.mjs";
import { issueVerifiedSession } from "../sessions.mjs";
import { databaseForTest } from "./sqliteAdapter.mjs";

test("all six role schedules use exact boundaries and reveal only the next target", () => {
  const cases = {
    consumer: [10000, 25000, 50000, 100000],
    retailer: [50000, 150000, 400000, 1000000],
    supplier: [50000, 150000, 400000, 1000000],
    sales_representative: [100000, 250000, 500000, 1000000],
    factory: [500000, 1000000, 2000000, 4000000],
    courier: [1500, 3000, 6000, 15000],
  };
  const tiers = ["basic", "silver", "gold", "platinum", "vip_success_partner"];
  for (const [role, thresholds] of Object.entries(cases)) {
    const values = thresholds.map(value => value * (role === "courier" ? 1 : 100));
    for (const [index, target] of values.entries()) {
      const before = membershipProgress(role, target - 1);
      assert.equal(before.tier, tiers[index]);
      assert.deepEqual(before.next, { tier: tiers[index + 1], target, remaining: 1 });
      assert.deepEqual(before.lockedTiers, tiers.slice(index + 2));
      assert.equal(membershipProgress(role, target).tier, tiers[index + 1]);
    }
    assert.equal(membershipProgress(role, values.at(-1)).next, null);
  }
  assert.throws(() => membershipProgress("unknown", 0), /role/);
  assert.throws(() => membershipProgress("consumer", 1.12), /progress/);
});

test("controlled events are deduplicated, active-only and recorded with immutable upgrades", async t => {
  const { database, sql } = databaseForTest(t);
  sql.exec(`INSERT INTO subscriber
    (id,role,phone,full_name,birth_date,governorate_code,district_code,address,latitude,longitude,created_at)
    VALUES ('account','consumer','+201000000001','Test','1990-01-01','g','d','a',30,31,1)`);
  const write = overrides => recordControlledMembershipProgress(database, {
    enabled: true, subscriberId: "account", role: "consumer", sourceId: "synthetic-1",
    amount: 2500000, now: 2, ...overrides,
  });
  assert.equal(await write(), null);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_membership_identity").get().n, 0);
  await assert.rejects(write({enabled: false}), /disabled/);
  for (const policy of ["terms", "privacy", "commission", "sales_purchase", "delivery"]) {
    sql.prepare("INSERT INTO subscriber_policy_acceptance VALUES ('account', ?, 'v1', 1)").run(policy);
  }
  sql.exec("UPDATE subscriber SET state='active', phone_verified_at=1 WHERE id='account'");
  const identity = sql.prepare("SELECT * FROM subscriber_membership_identity").get();
  assert.match(identity.membership_number, /^SFQ-[0-9A-F]{16}$/);
  const attempts = await Promise.all([write(), write()]);
  assert.deepEqual(sql.prepare("SELECT * FROM subscriber_membership_identity").get(), identity);
  assert.throws(() => sql.exec("UPDATE subscriber_membership_identity SET joined_at=0"), /immutable/);
  assert.equal(attempts.filter(entry => entry.counted).length, 1);
  assert.equal(attempts[1].tier, "gold");
  assert.equal(attempts[1].eligibleProgress, 2500000);
  assert.equal(await write({role: "retailer"}), null);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_membership_progress_event").get().n, 1);
  assert.deepEqual(sql.prepare("SELECT level FROM subscriber_membership_upgrade ORDER BY level").all().map(row => row.level), [1, 2]);
  assert.throws(() => sql.exec("DELETE FROM subscriber_membership_upgrade"), /immutable/);
  assert.throws(() => sql.exec("UPDATE subscriber_membership_progress_event SET amount=1"), /immutable/);
  await assert.rejects(write({sourceId:"overflow",amount:Number.MAX_SAFE_INTEGER}), /safe integer/);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM subscriber_membership_progress_event").get().n, 1);

  const origin = "https://safaqat-testing.pages.dev";
  const accountApi = enabled => createAccountApi({
    database, origin, clock: () => 4, membershipEnabled: enabled,
  });
  const session = await issueVerifiedSession(database, { subscriberId: "account", now: 3, expiresAt: 100 });
  const path = origin + "/api/account/membership";
  const headers = { Cookie: "__Host-safaqat_session=" + session.token };
  assert.equal((await accountApi(false)(new Request(path, { headers }))).status, 404);
  assert.equal((await accountApi(true)(new Request(path))).status, 401);
  assert.equal((await accountApi(true)(new Request(path + "?subscriber=another", { headers }))).status, 400);
  const response = await accountApi(true)(new Request(path, { headers }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.tier, "gold");
  assert.equal(result.membershipNumber, identity.membership_number);
  assert.equal(result.joinedAt, identity.joined_at);
  assert.equal(result.next.target, 5000000);
  assert.doesNotMatch(JSON.stringify(result), /10000000|synthetic-1/);
});
