import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../../app/src/app/owner/OwnerAdministration.tsx", import.meta.url), "utf8");
const inventory = source.match(/const modules: OwnerModule\[\] = \[([\s\S]*?)\n\];/)?.[1];
assert.ok(inventory, "owner module registry exists");
const modules = [...inventory.matchAll(/moduleItem\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"/g)];
const entries = [...inventory.matchAll(/\b(tool|toolReference)\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"[^"]+"\s*,\s*"(available|development|locked)"/g)];
const aliases = [...inventory.matchAll(/toolReference\(\s*"([^"]+)"\s*,\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"(?:available|development|locked)"\s*,\s*"([a-z0-9-]+)"/g)].map(match => ({ id: match[1], target: match[2] }));
const requiredModules = ["dashboard", "subscribers", "administrators", "catalog", "storefronts", "orders", "flash-deals", "sales-representatives", "delivery", "finance", "advertising", "notifications", "memberships", "disputes", "support", "analytics", "cloud-pos", "geography", "security", "infrastructure", "archive", "policies", "settings", "ai-assistant"];
const requiredPlannedTools = ["noc-observability", "noc-incident-management", "noc-alert-rules", "noc-early-warning", "noc-fault-isolation", "noc-safe-self-healing", "noc-maintenance-windows", "noc-capacity-forecast", "noc-runbooks", "infrastructure-backup-verification", "infrastructure-disaster-recovery", "infrastructure-capacity-forecast", "infrastructure-finops-usage", "infrastructure-finops-forecast", "infrastructure-queue-operations", "infrastructure-queue-retry-controls", "infrastructure-data-integrity", "infrastructure-idempotency-monitor", "infrastructure-load-test-sandbox", "infrastructure-sandbox-environments", "infrastructure-as-code", "infrastructure-workload-isolation", "infrastructure-resource-efficiency", "cyber-privacy-controls", "cyber-fraud-prevention", "analytics-smart-search", "settings-api-version-registry", "settings-release-management", "settings-accessibility-review"];
const ids = [...modules.map(match => match[1]), ...entries.map(match => match[2])];
const aliasIds = new Set(aliases.map(alias => alias.id));
const canonicalIds = new Set(entries.filter(match => match[1] === "tool").map(match => match[2]));
const canonicalEnglish = entries.filter(match => match[1] === "tool").map(match => match[4].trim().toLocaleLowerCase("en"));

test("owner dashboard keeps all 24 unique modules and every tool identifier unique", () => {
  assert.equal(modules.length, 24);
  assert.equal(entries.length, 160);
  assert.equal(aliases.length, 17);
  assert.equal(canonicalIds.size, 143);
  assert.deepEqual(modules.map(match => match[1]), requiredModules);
  assert.equal(new Set(ids).size, ids.length);
});

test("POS administration retains exactly 18 tool entries", () => {
  const start = inventory.indexOf('moduleItem("cloud-pos"');
  const end = inventory.indexOf('moduleItem("geography"', start);
  const pos = inventory.slice(start, end);
  assert.equal([...pos.matchAll(/\btool\(/g)].length + [...pos.matchAll(/\btoolReference\(/g)].length, 18);
});

test("duplicate functions are navigation references to existing canonical tools", () => {
  assert.deepEqual(aliases.map(({ id, target }) => [id, target]), [
    ["dashboard-capacity", "infrastructure-performance-center"],
    ["administrators-access-review", "administrators-role-grants"],
    ["administrators-change-history", "security-audit-log"],
    ["catalog-companies", "catalog-products"],
    ["catalog-categories", "catalog-products"],
    ["support-remote-assistance", "pos-remote-support"],
    ["security-sessions", "security-audit-log"],
    ["security-session-revoke", "security-audit-log"],
    ["security-access-events", "security-audit-log"],
    ["cyber-session-controls", "security-audit-log"],
    ["cyber-security-events", "security-audit-log"],
    ["infrastructure-database", "infrastructure-runtime"],
    ["infrastructure-storage", "infrastructure-runtime"],
    ["noc-service-health", "infrastructure-runtime"],
    ["noc-database-health", "infrastructure-runtime"],
    ["noc-storage-health", "infrastructure-runtime"],
    ["settings-readonly-config", "settings-services"],
  ]);
  for (const alias of aliases) {
    assert.ok(aliasIds.has(alias.id));
    assert.ok(canonicalIds.has(alias.target));
  }
  assert.equal(new Set(canonicalEnglish).size, canonicalEnglish.length, "canonical tools must not duplicate English labels");
  const sectionEntries = [...inventory.matchAll(/\btool\(\s*"([^"]+)"\s*,\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"available"\s*,\s*"(subscribers|permissions|statistics|security|settings|catalog|storage|infrastructure|memberships)"/g)];
  assert.equal(new Set(sectionEntries.map(match => match[2])).size, sectionEntries.length, "each active section has one canonical navigation entry");
  assert.match(source, /child\.navigationTarget \? <a[\s\S]*?selectTool\(module, child\)/);
});

test("planned reliability, scalability and efficiency tools remain non-operational", () => {
  const found = new Map(entries.map(match => [match[2], match[5]]));
  for (const id of requiredPlannedTools) {
    assert.ok(found.has(id), `missing planned tool ${id}`);
    assert.notEqual(found.get(id), "available", `${id} must remain disabled until implemented`);
  }
  assert.equal(found.get("noc-safe-self-healing"), "locked");
  assert.equal(found.get("cyber-fraud-prevention"), "locked");
});
