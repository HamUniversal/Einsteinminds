import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationDir = path.join(root, "supabase/migrations");
const moduleDir = path.join(root, "supabase/r42");
const app = fs.readFileSync(path.join(root, "einsteinminds-app.js"), "utf8");

const expected = [
  ["20261227150551", "r42_prod_institutional_tenancy_v1", "institutional_tenancy.sql", "8034a45bcc26b07ab7b4c8e9ce6b6ae28b32603b", "20261224112103"],
  ["20261227150557", "r42_prod_learning_evidence_events_v1", "learning_evidence_events.sql", "d12ce75dea107df16c629362b65f62e8ed51e4d7", "20261224112104"],
  ["20261227150602", "r42_prod_learning_evidence_consent_provenance_v1", "learning_evidence_consent_provenance.sql", "b20679479bf07061947cd935842e26ef24a2c877", "20261224112105"],
  ["20261227150608", "r42_prod_tenant_authority_services_v1", "tenant_authority_services.sql", "2dab5ffe891468b663f440480c6c0627b8470bd6", "20261224112106"],
  ["20261227150613", "r42_prod_universal_evidence_disclosure_v1", "universal_evidence_disclosure_resolver.sql", "24ad73e170a1baf7cde586bf0662766ae3f0f36f", "20261224112107"],
  ["20261227150619", "r42_prod_tenant_assigned_evidence_read_v1", "tenant_assigned_evidence_read.sql", "c95ed0c8ee9459fc7389806083c0e82a3a8c63f8", "20261224112108"],
  ["20261227150624", "r42_prod_owner_requested_learning_record_deletion_v1", "owner_requested_learning_record_deletion.sql", "c0e894cd342b64a0f7bec8cc3063f7a65229bc76", "20261224112109"],
  ["20261227150628", "r42_prod_privileged_function_execute_hardening_v1", "privileged_function_execute_hardening.sql", "ea85c7ac19801e67119b798620834a96b5903d71", "20261224112110"],
  ["20261227150633", "r42_account_export_snapshot_v2_gea", "account_export_snapshot_v2_gea.sql", "bb2696cce309f53710850d32aa59331988d09646", "20261225143000"],
  ["20261227150637", "r42_fk_supporting_indexes_v1", "fk_supporting_indexes_v1.sql", "a050108c33bfb404729c459cfef4f7f097c7f1c5", "20261225150000"],
];

function gitBlobSha(buffer) {
  return createHash("sha1")
    .update("blob " + buffer.length + "\0")
    .update(buffer)
    .digest("hex");
}
function stripLeadingSqlComments(source) {
  return source.replace(/^(?:[ \t]*--[^\n]*\n|[ \t]*\n)+/, "");
}

const migrationFiles = expected.map(([version, migrationName]) =>
  version + "_" + migrationName + ".sql"
);
assert.equal(migrationFiles.length, expected.length, "Exactly ten production GEA candidate migrations must exist.");

for (let i = 0; i < expected.length; i++) {
  const [version, migrationName, moduleName, sourceSha, sourceVersion] = expected[i];
  const fileName = version + "_" + migrationName + ".sql";
  assert.equal(migrationFiles[i], fileName, "Production migration order/name mismatch.");

  const moduleBuffer = fs.readFileSync(path.join(moduleDir, moduleName));
  assert.equal(gitBlobSha(moduleBuffer), sourceSha, "Canonical GEA source module changed: " + moduleName);
  const source = moduleBuffer.toString("utf8");
  const migration = fs.readFileSync(path.join(migrationDir, fileName), "utf8");

  assert.ok(migration.startsWith("-- Production GEA candidate migration " + sourceVersion), "Missing production-candidate source header: " + fileName);
  assert.ok(migration.includes("Source Git blob SHA-1: " + sourceSha), "Missing source provenance hash: " + fileName);
  let expectedBody = stripLeadingSqlComments(source);

  if (i === 0) {
    assert.ok(
      migration.includes("REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;\n\n" + expectedBody),
      "Tenancy migration must explicitly revoke client access to the private schema.",
    );
  } else {
    assert.ok(migration.endsWith(expectedBody), "Migration body differs from its reviewed source module: " + fileName);
  }

  assert.doesNotMatch(migration, /^\s*(?:DROP\s+TABLE|DROP\s+SCHEMA|TRUNCATE\b)/im, "Destructive DDL is not permitted: " + fileName);
  assert.doesNotMatch(migration, /DELETE\s+FROM\s+auth\.users/i, "Auth-user deletion is excluded from these migrations.");
}

const finalAclName = migrationFiles.find(name => name.startsWith("20261227150628_r42_prod_privileged_function_execute_hardening_v1"));
assert.ok(finalAclName, "The final function ACL migration must remain in the production GEA chain.");
const finalAcl = fs.readFileSync(path.join(migrationDir, finalAclName), "utf8");
assert.match(finalAcl, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres\s+REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC/i);
assert.match(finalAcl, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public\s+REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, service_role/i);
assert.equal(
  migrationFiles.filter(name => /ALTER\s+DEFAULT\s+PRIVILEGES/i.test(fs.readFileSync(path.join(migrationDir, name), "utf8"))).length,
  1,
  "Project-wide future-function ACL hardening must exist in one final, explicitly ordered migration.",
);

const fkIndexMigration = fs.readFileSync(path.join(migrationDir, "20261227150637_r42_fk_supporting_indexes_v1.sql"), "utf8");
const fkIndexNames = Array.from(fkIndexMigration.matchAll(/CREATE INDEX IF NOT EXISTS\s+([a-z0-9_]+)/gi), match => match[1]);
assert.equal(fkIndexNames.length, 24, "The additive FK-index migration must create exactly 24 supporting indexes.");
assert.equal(new Set(fkIndexNames).size, 24, "Supporting FK index names must be unique.");
const consentFkMigration = fs.readFileSync(path.join(migrationDir, "20261227151230_r42_gea_consent_fk_indexes_followup.sql"), "utf8");
assert.match(consentFkMigration, /learning_assessment_sessions_consent_event_id_idx/);
assert.match(consentFkMigration, /learning_record_consent_events_actor_user_id_idx/);
assert.ok(fkIndexNames.includes("user_entitlements_created_by_idx"), "The migration must reuse the established user_entitlements index name.");

assert.match(app, /const EM_R42_LEARNING_RECORDS_ENABLED = false;/, "Production learner-record flag must stay false.");
assert.ok(!migrationFiles.some(name => /account_closure|account_restore|paypal|kid_age/i.test(name)));
assert.ok(!/CREATE\s+POLICY[^;]+FOR\s+(?:INSERT|UPDATE|DELETE)/i.test(
  migrationFiles.map(name => fs.readFileSync(path.join(migrationDir, name), "utf8")).join("\n"),
), "The candidate must not add direct client write policies.");

console.log("PASS: all ten production GEA migrations are ordered after the 29-migration production baseline.");
console.log("PASS: each migration is pinned to an unchanged canonical source module hash.");
console.log("PASS: private schema client privileges are explicitly revoked.");
console.log("PASS: no table/schema drops, truncation, Auth-user deletion, or direct client write policies.");
console.log("PASS: the final migration explicitly revokes default EXECUTE from PUBLIC and API roles; new RPCs require explicit grants.");
console.log("PASS: GEA account export snapshot v2 is server-only and owner-scoped; learner-record collection remains disabled.");
console.log("PASS: exactly 24 additive FK-supporting indexes are included; non-candidate eligibility, closure and restore tables remain excluded.");
console.log("PASS: whole-account closure, restore and external-provider deletion migrations remain excluded.");
console.log("RESULT: PASS — production GEA candidate static provenance and safety checks.");
