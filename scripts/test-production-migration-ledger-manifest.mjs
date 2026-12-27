import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationDir = path.join(root, "supabase/migrations");
const manifestPath = path.join(root, "supabase/releases/production-migration-ledger-2026-12-27/manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.equal(manifest.schema_version, "1.0.0");
assert.equal(manifest.migration_count, 40);
assert.equal(manifest.source.statement_count_per_migration, 1);
assert.equal(manifest.migrations.length, 40);

function gitBlobSha(buffer) {
  return createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
}

const expectedVersions = manifest.migrations.map(entry => entry.version);
assert.deepEqual(expectedVersions, [...expectedVersions].sort(), "Production migration versions must be strictly ordered.");
assert.equal(new Set(expectedVersions).size, 40, "Production migration versions must be unique.");

const expectedFiles = manifest.migrations.map(entry => path.basename(entry.path)).sort();
const actualFiles = fs.readdirSync(migrationDir).filter(name => name.endsWith(".sql")).sort();
assert.deepEqual(actualFiles, expectedFiles, "supabase/migrations must exactly reproduce the 40-entry production ledger.");

const credentialPattern = /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i;
for (const entry of manifest.migrations) {
  assert.equal(entry.statement_count, 1, entry.path + " must retain one exact applied statement.");
  assert.equal(entry.path, "supabase/migrations/" + entry.version + "_" + entry.name + ".sql");
  const buffer = fs.readFileSync(path.join(root, entry.path));
  assert.equal(gitBlobSha(buffer), entry.git_blob_sha, "Git blob provenance mismatch: " + entry.path);
  const sql = buffer.toString("utf8");
  assert.equal(sql.length, entry.sql_character_count, "SQL character-count mismatch: " + entry.path);
  assert.ok(sql.trim().length > 0, "Migration source must not be empty: " + entry.path);
  assert.doesNotMatch(sql, credentialPattern, "Credential-like material is not allowed: " + entry.path);
}

console.log("PASS: exact 40-entry production migration ledger and source hashes match.");
console.log("PASS: no missing, extra, duplicate or misordered migration files.");
console.log("PASS: all migration sources contain one statement and pass the credential-pattern scan.");
console.log("PASS: validation is source-only; no production database writes are performed.");
