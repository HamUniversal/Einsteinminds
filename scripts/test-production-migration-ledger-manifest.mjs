import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationDir = path.join(root, "supabase/migrations");
const priorPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-28/manifest.json");
const previousAppliedPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-29/manifest.json");
const appliedPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-31/manifest.json");
const candidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-28/manifest.json");
const prior = JSON.parse(fs.readFileSync(priorPath, "utf8"));
const previousApplied = JSON.parse(fs.readFileSync(previousAppliedPath, "utf8"));
const applied = JSON.parse(fs.readFileSync(appliedPath, "utf8"));
const candidate = JSON.parse(fs.readFileSync(candidatePath, "utf8"));
const sessionCandidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-31/gea-active-session-guard-v1.json");
const sessionCandidate = JSON.parse(fs.readFileSync(sessionCandidatePath, "utf8"));
const rlsCandidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-31/gea-rls-active-session-freeze-v1.json");
const rlsCandidate = JSON.parse(fs.readFileSync(rlsCandidatePath, "utf8"));
const internalCandidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-31/gea-internal-session-freeze-helper-v1.json");
const internalCandidate = JSON.parse(fs.readFileSync(internalCandidatePath, "utf8"));



assert.equal(prior.migration_count, 41, "Preserve the previous 41-entry applied production baseline.");
assert.equal(previousApplied.snapshot_date, "2026-12-29");
assert.equal(previousApplied.migration_count, 42);
assert.equal(previousApplied.migrations.length, 42);
assert.equal(applied.snapshot_date, "2026-12-31");
assert.equal(applied.migration_count, 45);
assert.equal(applied.migrations.length, 45);
assert.deepEqual(applied.migrations.slice(0, 42), previousApplied.migrations,
  "The 45-entry ledger must preserve the complete 42-entry production history.");
assert.equal(candidate.status, "applied");
assert.equal(candidate.applied_version, "20261227170950");
assert.equal(candidate.migrations.length, 1);

function gitBlobSha(buffer) {
  return createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
}

const credentialPattern = /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i;

const versions = applied.migrations.map(entry => entry.version);
assert.deepEqual(versions, [...versions].sort(), "Applied production migration versions must be strictly ordered.");
assert.equal(new Set(versions).size, 45, "Applied production migration versions must be unique.");
const entry = candidate.migrations[0];
assert.equal(entry.version, "20261227170950");
assert.equal(entry.name, "r42_prod_account_closure_persistence_v1");
assert.equal(entry.path, "supabase/migrations/20261227170950_r42_prod_account_closure_persistence_v1.sql");
const appliedEntry = applied.migrations.find(x => x.version === entry.version);
assert.ok(appliedEntry, "The closure migration must exist in the current applied production ledger.");
assert.deepEqual(appliedEntry, entry, "Candidate evidence must match the actual applied manifest entry.");

const fkIndexEntry = applied.migrations.find(x => x.version === "20261229122452");
assert.ok(fkIndexEntry, "The applied account-closure FK index migration must exist in the production ledger.");
assert.equal(fkIndexEntry.name, "r42_account_closure_fk_indexes_v1");
assert.equal(fkIndexEntry.path, "supabase/migrations/20261229122452_r42_account_closure_fk_indexes_v1.sql");
assert.equal(fkIndexEntry.statement_count, 1);
assert.equal(fkIndexEntry.sql_character_count, 873);
assert.equal(fkIndexEntry.git_blob_sha, "44c09751166617dffd1a4723b540bdb008026629");

const rlsEntry = rlsCandidate.migrations[0];
assert.equal(rlsCandidate.snapshot_date, "2026-12-31");
assert.equal(rlsCandidate.status, "applied");
assert.equal(rlsCandidate.applied_version, "20261230214228");
assert.equal(rlsCandidate.migration_count, 1);
assert.equal(rlsEntry.version, "20261230214228");
assert.equal(rlsEntry.name, "gea_rls_active_session_freeze_v1");
assert.equal(rlsEntry.path, "supabase/migrations/20261230214228_gea_rls_active_session_freeze_v1.sql");
assert.equal(rlsEntry.deployment_state, "applied");
const appliedRlsEntry = applied.migrations.find(item => item.version === rlsEntry.version);
assert.ok(appliedRlsEntry, "The RLS session-freeze migration must be present in the applied production ledger.");
for (const key of ["version", "name", "path", "statement_count", "sql_character_count", "git_blob_sha"]) {
  assert.equal(appliedRlsEntry[key], rlsEntry[key], "Applied ledger and RLS freeze evidence must match for " + key + ".");
}
const internalEntry = internalCandidate.migrations[0];
assert.equal(internalCandidate.snapshot_date, "2026-12-31");
assert.equal(internalCandidate.status, "applied");
assert.equal(internalCandidate.applied_version, "20261231092103");
assert.equal(internalCandidate.migration_count, 1);
assert.equal(internalEntry.version, "20261231092103");
assert.equal(internalEntry.name, "gea_internal_session_freeze_helper_v1");
assert.equal(internalEntry.path, "supabase/migrations/20261231092103_gea_internal_session_freeze_helper_v1.sql");
assert.equal(internalEntry.deployment_state, "applied");
const appliedInternalEntry = applied.migrations.find(item => item.version === internalEntry.version);
assert.ok(appliedInternalEntry, "The internal GEA session helper migration must be present in the applied production ledger.");
for (const key of ["version", "name", "path", "statement_count", "sql_character_count", "git_blob_sha"]) {
  assert.equal(appliedInternalEntry[key], internalEntry[key], "Applied ledger and internal helper evidence must match for " + key + ".");
}
const internalBuffer = fs.readFileSync(path.join(root, internalEntry.path));
assert.equal(gitBlobSha(internalBuffer), internalEntry.git_blob_sha, "Internal helper migration source Git blob SHA mismatch.");
assert.equal(internalBuffer.toString("utf8").length, internalEntry.sql_character_count, "Internal helper migration SQL character-count mismatch.");
assert.doesNotMatch(internalBuffer.toString("utf8"), credentialPattern,
  "Credential-like content is not allowed in the applied internal helper migration.");

const expectedFiles = applied.migrations.map(item => path.basename(item.path)).sort();
const actualFiles = fs.readdirSync(migrationDir).filter(name => name.endsWith(".sql")).sort();
assert.deepEqual(actualFiles, expectedFiles,
  "supabase/migrations must exactly reproduce the 45-entry applied production migration ledger.");
const rlsBuffer = fs.readFileSync(path.join(root, rlsEntry.path));
assert.equal(gitBlobSha(rlsBuffer), rlsEntry.git_blob_sha, "RLS session-freeze source Git blob SHA mismatch.");
assert.equal(rlsBuffer.toString("utf8").length, rlsEntry.sql_character_count, "RLS session-freeze SQL character-count mismatch.");
assert.doesNotMatch(rlsBuffer.toString("utf8"), credentialPattern,
  "Credential-like content is not allowed in the applied RLS session-freeze migration.");
assert.equal(sessionCandidate.snapshot_date, "2026-12-31");
assert.equal(sessionCandidate.status, "applied");
assert.equal(sessionCandidate.applied_version, "20261230205831");
assert.equal(sessionCandidate.migration_count, 1);
const sessionEntry = sessionCandidate.migrations[0];
assert.equal(sessionEntry.version, "20261230205831");
assert.equal(sessionEntry.name, "gea_active_session_guard_v1");
assert.equal(sessionEntry.path, "supabase/migrations/20261230205831_gea_active_session_guard_v1.sql");
assert.equal(sessionEntry.statement_count, 1);
assert.equal(sessionEntry.deployment_state, "applied");
const appliedSessionEntry = applied.migrations.find(item => item.version === sessionEntry.version);
assert.ok(appliedSessionEntry, "The active-session guard must be present in the applied production ledger.");
for (const key of ["version", "name", "path", "statement_count", "sql_character_count", "git_blob_sha"]) {
  assert.equal(appliedSessionEntry[key], sessionEntry[key], "Applied ledger and guard evidence must match for " + key + ".");
}
const sessionBuffer = fs.readFileSync(path.join(root, sessionEntry.path));
assert.equal(gitBlobSha(sessionBuffer), sessionEntry.git_blob_sha, "Session guard candidate Git blob SHA mismatch.");
assert.equal(sessionBuffer.toString("utf8").length, sessionEntry.sql_character_count, "Session guard candidate SQL character-count mismatch.");
assert.doesNotMatch(sessionBuffer.toString("utf8"), /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  "Credential-like content is not allowed in the applied guard migration.");

for (const migration of applied.migrations) {
  assert.equal(migration.statement_count, 1, migration.path + " must retain one applied SQL statement.");
  assert.equal(migration.path, "supabase/migrations/" + migration.version + "_" + migration.name + ".sql");
  const buffer = fs.readFileSync(path.join(root, migration.path));
  assert.equal(gitBlobSha(buffer), migration.git_blob_sha, "Git blob provenance mismatch: " + migration.path);
  const sql = buffer.toString("utf8");
  assert.equal(sql.length, migration.sql_character_count, "SQL character-count mismatch: " + migration.path);
  assert.ok(sql.trim().length > 0);
  assert.doesNotMatch(sql, credentialPattern, "Credential-like content is not allowed: " + migration.path);
}

console.log("PASS: exact 45-entry applied production migration ledger and source hashes match.");
console.log("PASS: prior 41-entry and 42-entry production ledgers remain preserved as history.");
console.log("PASS: closure persistence migration matches the actual database-generated version and applied source.");
console.log("PASS: active-session guard source hash and Supabase-assigned applied version match the production ledger.");
console.log("PASS: RLS session-freeze migration is recorded as applied at Supabase-assigned version 20261230214228.");
console.log("PASS: no missing, extra, duplicate, misordered or credential-bearing applied migration files.");
console.log("PASS: validation is source-provenance only; no production database writes.");
