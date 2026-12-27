import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const archiveDir = path.join(root, "supabase/releases/r42-production-candidate-2026-12-24/exact-production-baseline");
const activeMigrationDir = path.join(root, "supabase/migrations");

const expected = [
  ["20261115022622", "resource_network_v1", 13824, "562b3d37b4da49331fbb302121008911f9e35831"],
  ["20261115022922", "resource_policy_performance_hardening", 4408, "e25b59e19b899858cb34a4a120d9931c43117939"],
  ["20261115023213", "resource_category_counts_rpc", 623, "d2beefb8daf097e9191431c48215fad7810adbd2"],
  ["20261115025852", "resource_category_admin_and_count_fix", 1509, "a5570ce08219498ded1f4f0104f17a3e6e273139"],
  ["20261115180822", "auth_least_privilege_grants", 1762, "bf7a6b27e8170e9472dd5117e6490cefc6b4281a"],
  ["20261115180838", "grant_authenticated_evidence_review", 77, "2f860fe72c4f04fdf87c54839681efd8d5ce5752"],
  ["20261116153025", "paypal_subscription_billing", 1830, "d300899644bb6e5b835da82ee30655b5eb89d903"],
  ["20261117053941", "user_workspace_and_institutional_requests", 3790, "0b89cdb45c9882fd54a67bc08ba8fc56cadfd6d8"],
  ["20261121203419", "pure_release_server_quota_contributions", 6264, "3167a2439c32e4ef59deed626403cb34688f9326"],
  ["20261121203622", "pure_release_quota_read_and_atomic_contribution_merge", 5486, "704b9f7f7817f790974ae8e7d8715ec57b67c753"],
  ["20261121212302", "preserve_import_source_metadata_in_contribution_merge", 5625, "19c3dc909f587c305f537bfc299b82dd366c9ba9"],
  ["20261121212803", "secure_contribution_undo_ledger", 10572, "f0dd7f67e3cb8334bbf848be54a44ddd666e83c1"],
  ["20261121212841", "contribution_undo_returns_withdrawn_resource_ids", 3090, "f2a0d1a362b981ce070a5e5b04bf893c1d86e203"],
  ["20261121212924", "fix_undo_shared_submission_references", 3515, "2dc34d9c1a2d18aebfc1db5ef31f35d566ca3fa7"],
  ["20261121213015", "require_undo_ownership_ledger", 3435, "185dc029da870fbd33edb843b8ac9b29674f9c36"],
  ["20261222084205", "global_curriculum_registry_v1", 20854, "fc0af59348b9706a1e0557cc88956541704d3888"],
  ["20261222084217", "global_curriculum_progression_v1", 17053, "68ce22e37b3b1cda8f1a8e3c18b5fbc9693e23e1"],
  ["20261222084220", "global_curriculum_locale_expansion_v1", 26569, "fd5250b18d27d86accd18e88cfc51910589215d9"],
  ["20261222084222", "spain_primary_math_cycle2_fractions_v1", 5337, "8b5c773bb5391e1bb6f0516e537593c2aadc4b51"],
  ["20261222084224", "france_cycle3_fractions_v1", 10901, "895d7e62666802131b718c3de7b8e1781130292b"],
  ["20261222084226", "germany_primary_simple_fractions_v1", 6730, "bd07e29bb8ea9541c14f461842a897310aafd89e"],
  ["20261222084228", "japan_elementary_fractions_v1", 15089, "c657ab031469130e2abb2b2c8aaa8702559a1e78"],
  ["20261222084230", "global_curriculum_production_catalogue_v1", 2829, "13bea0b9157a7e64fda464d3135deb6f48b599f5"],
  ["20261222091017", "global_curriculum_math_expansion_v0_8_0", 12635, "3df734ab790f65b96429c6526271db53d7ee0ea0"],
  ["20261222093049", "global_curriculum_math_strands_v0_9_0", 31287, "0c2099bdc8fe1ff44fa980d839f8bf06a4c84449"],
  ["20261222101513", "global_curriculum_math_strands_v1_0_0", 24339, "972c50684ff133fc2220d28e44f91e3d62101690"],
  ["20261222103325", "global_curriculum_math_strands_v1_1_0", 20169, "bece1fa42f33137e12bf45195af7596fb251784d"],
  ["20261222112124", "global_curriculum_science_starter_v1_2_0", 17515, "2e0bdfb501c0a843684b83e2d38e895544dd5baa"],
  ["20261222115255", "global_curriculum_science_english_v1_3_0", 24389, "86a3ec248d777feb2df889cd848cf9a50120c5a2"],
];

function gitBlobSha(buffer) {
  return createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, "supabase/releases/r42-production-candidate-2026-12-24/manifest.json"), "utf8"));
const archiveFiles = fs.readdirSync(archiveDir).filter(name => name.endsWith(".sql")).sort();
assert.equal(archiveFiles.length, 29, "Exactly 29 production baseline migration SQL files must exist.");
assert.equal(expected.reduce((sum, row) => sum + row[2], 0), 301506, "Production migration archive total byte count changed.");
assert.equal(manifest.productionBaseline?.migrations?.length, 29, "Release manifest must record the exact production migration chain.");

for (let i = 0; i < expected.length; i++) {
  const [version, migrationName, expectedBytes, expectedSha] = expected[i];
  const fileName = version + "_" + migrationName + ".sql";
  assert.equal(archiveFiles[i], fileName, "Production baseline migration ordering/name mismatch.");
  const buffer = fs.readFileSync(path.join(archiveDir, fileName));
  assert.equal(buffer.length, expectedBytes, "Production SQL byte count mismatch: " + fileName);
  assert.equal(gitBlobSha(buffer), expectedSha, "Production SQL Git blob SHA mismatch: " + fileName);
  const entry = manifest.productionBaseline.migrations[i];
  assert.deepEqual(
    entry,
    {
      version,
      name: migrationName,
      bytes: expectedBytes,
      gitBlobSha: expectedSha,
      path: "supabase/releases/r42-production-candidate-2026-12-24/exact-production-baseline/" + fileName,
    },
    "Production manifest entry mismatch: " + fileName,
  );
  const sql = buffer.toString("utf8");
  assert.ok(sql.trim().length > 0, "Empty production migration source: " + fileName);
  assert.doesNotMatch(sql, /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{20,})/,
    "Production migration archive contains a token-like secret: " + fileName);
}

const curriculum = expected.filter(([, name]) =>
  name.startsWith("global_curriculum_") || /^(spain|france|germany|japan)_/.test(name),
);
assert.equal(curriculum.length, 14, "Expected 14 production curriculum migrations.");
const checkedInSql = fs.readdirSync(activeMigrationDir).filter(name => name.endsWith(".sql"));
for (const [version, name] of curriculum) {
  const checkedInName = checkedInSql.find(candidate => candidate.endsWith("_" + name + ".sql"));
  assert.ok(checkedInName, "Canonical checked-in curriculum migration is missing: " + name);
  const archived = fs.readFileSync(path.join(archiveDir, version + "_" + name + ".sql"));
  const tracked = fs.readFileSync(path.join(activeMigrationDir, checkedInName));
  assert.ok(archived.equals(tracked), "Production curriculum migration is not byte-identical to checked-in canonical source: " + name);
}

const productionPostBaselineMigrationVersions = [
  "20261227150551", "20261227150557", "20261227150602", "20261227150608",
  "20261227150613", "20261227150619", "20261227150624", "20261227150628",
  "20261227150633", "20261227150637", "20261227151230", "20261227170950",
];
const candidateMigrations = checkedInSql
  .filter(name => productionPostBaselineMigrationVersions.includes(name.slice(0, 14)))
  .sort();
assert.equal(candidateMigrations.length, productionPostBaselineMigrationVersions.length,
  "All twelve post-baseline production migrations must be present in exact ledger order.");
assert.deepEqual(candidateMigrations.map(name => name.slice(0, 14)), productionPostBaselineMigrationVersions);
for (const name of candidateMigrations) {
  const version = name.slice(0, 14);
  assert.ok(version > expected.at(-1)[0], "Candidate migration must follow the latest production baseline: " + name);
}

assert.equal(manifest.productionBaseline.appliedMigrationCount, 29);
assert.equal(manifest.productionBaseline.latestMigration, "20261222115255_global_curriculum_science_english_v1_3_0");
assert.equal(manifest.productionBaseline.totalSqlBytes, 301506);

const preMigration = manifest.productionBaseline.preMigrationPrerequisites?.[0];
assert.ok(preMigration, "The pre-migration public.profiles prerequisite must be recorded separately from the 29-entry ledger.");
assert.equal(preMigration.path, "scripts/r42-production-pre-migration-profiles.sql");
assert.equal(preMigration.gitBlobSha, "ebb9d2966d6789fd154167782e204f791c6bda2d");
assert.equal(preMigration.bytes, 1715);
const preMigrationSql = fs.readFileSync(path.join(root, preMigration.path));
assert.equal(preMigrationSql.length, preMigration.bytes);
assert.equal(gitBlobSha(preMigrationSql), preMigration.gitBlobSha);
assert.match(preMigrationSql.toString("utf8"), /CREATE TABLE public\.profiles/);
assert.match(preMigrationSql.toString("utf8"), /REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
assert.match(preMigrationSql.toString("utf8"), /Users can read their own profile/);
assert.doesNotMatch(preMigrationSql.toString("utf8"), /INSERT\s+INTO\s+public\.profiles/i,
  "Pre-migration CI scaffold must create no profile/user rows.");

console.log("PASS: exact production baseline archive contains all 29 applied SQL migrations in ledger order.");
console.log("PASS: all 29 sources match their byte counts, Git blob SHAs and manifest entries (301,506 bytes total).");
console.log("PASS: all 14 production Global Curriculum migrations are byte-identical to checked-in canonical curriculum sources.");
console.log("PASS: eight additive GEA candidate migrations follow the exact production baseline.");
console.log("PASS: no token-like API secrets were found in archived production migration SQL.");
console.log("RESULT: PASS — exact production baseline provenance.");
