import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationDir = path.join(root, "supabase/migrations");
const priorPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-28/manifest.json");
const appliedPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-29/manifest.json");
const candidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-28/manifest.json");
const prior = JSON.parse(fs.readFileSync(priorPath, "utf8"));
const applied = JSON.parse(fs.readFileSync(appliedPath, "utf8"));
const candidate = JSON.parse(fs.readFileSync(candidatePath, "utf8"));
const sessionCandidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-31/gea-active-session-guard-v1.json");
const sessionCandidate = JSON.parse(fs.readFileSync(sessionCandidatePath, "utf8"));


assert.equal(prior.migration_count, 41, "Preserve the previous 41-entry applied production baseline.");
assert.equal(applied.snapshot_date, "2026-12-29");
assert.equal(applied.migration_count, 42);
assert.equal(applied.migrations.length, 42);
assert.equal(candidate.status, "applied");
assert.equal(candidate.applied_version, "20261227170950");
assert.equal(candidate.migrations.length, 1);

function gitBlobSha(buffer) {
  return createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
}

const versions = applied.migrations.map(entry => entry.version);
assert.deepEqual(versions, [...versions].sort(), "Applied production migration versions must be strictly ordered.");
assert.equal(new Set(versions).size, 42, "Applied production migration versions must be unique.");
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

const expectedFiles = [
  ...applied.migrations.map(item => path.basename(item.path)),
  path.basename(sessionCandidate.migrations[0].path),
].sort();
const actualFiles = fs.readdirSync(migrationDir).filter(name => name.endsWith(".sql")).sort();
assert.deepEqual(actualFiles, expectedFiles,
  "supabase/migrations must contain the exact 42 applied production migrations plus the one hash-pinned pending session-guard candidate.");
assert.equal(sessionCandidate.snapshot_date, "2026-12-31");
assert.equal(sessionCandidate.status, "pending_not_applied");
assert.equal(sessionCandidate.migration_count, 1);
const sessionEntry = sessionCandidate.migrations[0];
assert.equal(sessionEntry.version, "20261230203832");
assert.equal(sessionEntry.name, "gea_active_session_guard_v1");
assert.equal(sessionEntry.path, "supabase/migrations/20261230203832_gea_active_session_guard_v1.sql");
assert.equal(sessionEntry.statement_count, 1);
assert.equal(sessionEntry.deployment_state, "candidate_not_applied");
assert.equal(applied.migrations.some(item => item.version === sessionEntry.version), false,
  "The session guard candidate must not be misrepresented as already applied.");
const sessionBuffer = fs.readFileSync(path.join(root, sessionEntry.path));
assert.equal(gitBlobSha(sessionBuffer), sessionEntry.git_blob_sha, "Session guard candidate Git blob SHA mismatch.");
assert.equal(sessionBuffer.toString("utf8").length, sessionEntry.sql_character_count, "Session guard candidate SQL character-count mismatch.");
assert.doesNotMatch(sessionBuffer.toString("utf8"), /\\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})\\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  "Credential-like content is not allowed in the pending candidate.");

const credentialPattern = /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i;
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

console.log("PASS: exact 42-entry applied production migration ledger and source hashes match.");
console.log("PASS: prior 41-entry production ledger remains preserved as history.");
console.log("PASS: closure persistence migration matches the actual database-generated version and applied source.");
console.log("PASS: exactly one hash-pinned, explicitly pending GEA session-guard migration candidate is present.");
console.log("PASS: no missing, extra, duplicate, misordered or credential-bearing applied migration files.");
console.log("PASS: validation is source-provenance only; no production database writes.");
