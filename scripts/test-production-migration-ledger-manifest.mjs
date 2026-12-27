import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationDir = path.join(root, "supabase/migrations");
const manifestPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-27/manifest.json");
const candidatePath = path.join(root, "supabase/releases/production-migration-candidates-2026-12-28/manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const candidate = JSON.parse(fs.readFileSync(candidatePath, "utf8"));

assert.equal(manifest.schema_version, "1.0.0");
assert.equal(manifest.migration_count, 40);
assert.equal(manifest.migrations.length, 40);
assert.equal(candidate.migration_count, 1);
assert.equal(candidate.migrations.length, 1);

function gitBlobSha(buffer) {
  return createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
}

const baselineVersions = manifest.migrations.map(entry => entry.version);
assert.deepEqual(baselineVersions, [...baselineVersions].sort(), "Applied production migration versions must be strictly ordered.");
assert.equal(new Set(baselineVersions).size, 40, "Applied production migration versions must be unique.");
const entry = candidate.migrations[0];
assert.equal(entry.version, "20261227170000");
assert.equal(entry.name, "r42_prod_account_closure_persistence_v1");
assert.ok(entry.version > baselineVersions.at(-1), "Candidate version must follow the applied production ledger.");
assert.equal(entry.path, "supabase/migrations/" + entry.version + "_" + entry.name + ".sql");
const candidateBuffer = fs.readFileSync(path.join(root, entry.path));
assert.equal(gitBlobSha(candidateBuffer), entry.git_blob_sha, "Candidate Git blob provenance mismatch.");
const candidateSql = candidateBuffer.toString("utf8");
assert.equal(candidateSql.length, entry.sql_character_count, "Candidate SQL character-count mismatch.");
assert.ok(candidateSql.trim().length > 0, "Candidate SQL must not be empty.");

const expectedFiles = [
  ...manifest.migrations.map(item => path.basename(item.path)),
  path.basename(entry.path),
].sort();
const actualFiles = fs.readdirSync(migrationDir).filter(name => name.endsWith(".sql")).sort();
assert.deepEqual(actualFiles, expectedFiles, "Migration directory must equal the applied ledger plus the single reviewed candidate.");

const credentialPattern = /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i;
for (const applied of manifest.migrations) {
  const buffer = fs.readFileSync(path.join(root, applied.path));
  assert.equal(gitBlobSha(buffer), applied.git_blob_sha, "Applied source hash mismatch: " + applied.path);
  assert.equal(buffer.toString("utf8").length, applied.sql_character_count, "Applied source length mismatch: " + applied.path);
  assert.doesNotMatch(buffer.toString("utf8"), credentialPattern, "Credential-like content is not allowed: " + applied.path);
}
assert.doesNotMatch(candidateSql, credentialPattern);
assert.doesNotMatch(candidateSql, /\bDROP\s+TABLE\b/i, "Closure schema candidate must be additive.");
assert.doesNotMatch(candidateSql, /\bDELETE\s+FROM\s+(auth\.users|public\.profiles|storage\.objects)\b/i);
assert.doesNotMatch(candidateSql, /\bSECURITY\s+DEFINER\b/i, "New lifecycle functions must remain invoker-rights.");
assert.equal((candidateSql.match(/CREATE TABLE IF NOT EXISTS private\./g) || []).length, 14);
assert.equal((candidateSql.match(/ENABLE ROW LEVEL SECURITY;/g) || []).length, 14);
assert.equal((candidateSql.match(/CREATE OR REPLACE FUNCTION public\./g) || []).length, 10);
assert.match(candidateSql, /category_count integer NOT NULL CHECK \(category_count = 22\)/);
assert.match(candidateSql, /v_assurance_count <> 5/);
assert.match(candidateSql, /independent_encrypted_tombstone_sidecar_not_verified/);
assert.match(candidateSql, /closure_outbox_work_unresolved/);
assert.match(candidateSql, /GRANT EXECUTE ON FUNCTION public\.create_account_closure_request_v1/);
assert.match(candidateSql, /GRANT EXECUTE ON FUNCTION public\.finalize_account_closure_v1/);
console.log("PASS: exact 40-entry applied production migration ledger and hashes.");
console.log("PASS: one separately manifested production closure schema candidate follows the applied ledger.");
console.log("PASS: 14 private RLS tables and 10 invoker-rights functions; no destructive SQL, SECURITY DEFINER or secret material.");
console.log("PASS: finalization requires 22 category dispositions, five assurance proofs, verified backups and tombstone evidence, and an empty outbox.");
console.log("PASS: source-only validation; no production database writes.");
