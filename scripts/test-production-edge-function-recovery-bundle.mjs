import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = "supabase/releases/production-edge-functions-2027-01-03";
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
assert.equal(manifest.schemaVersion, "1.0.0");
assert.equal(manifest.sourceProject, "fxxjainrhtdezyzbqynn");
assert.equal(manifest.region, "us-west-2");
assert.equal(manifest.capturedAt, "2027-01-03");
assert.equal(manifest.activeFunctionCount, 18);
assert.equal(manifest.sourceFiles.length, 3);
assert.equal(manifest.environmentReferencesFile, "environment-references.json");
const environmentReferences = JSON.parse(fs.readFileSync(path.join(root, manifest.environmentReferencesFile), "utf8"));
assert.equal(environmentReferences.environmentReferenceCount, 28);
assert.equal(environmentReferences.policy.valuesIncluded, false);

assert.equal(manifest.platformBaselineFile, "production-baseline.json");
const baseline = JSON.parse(fs.readFileSync(path.join(root, manifest.platformBaselineFile), "utf8"));
assert.equal(baseline.schemaVersion, "1.0.0");
assert.equal(baseline.capturedAt, "2027-01-03");
assert.equal(baseline.project.ref, manifest.sourceProject);
assert.equal(baseline.project.region, "us-west-2");
assert.equal(baseline.project.status, "ACTIVE_HEALTHY");
assert.equal(baseline.project.postgresEngine, "17");
assert.equal(baseline.migrations.count, 45);
assert.equal(baseline.migrations.entries.length, 45);
assert.equal(new Set(baseline.migrations.entries.map(x => x.version)).size, 45);
assert.equal(baseline.extensions.count, 78);
assert.equal(baseline.extensions.entries.length, 78);
assert.equal(baseline.publishableKeyMetadata.count, 2);
assert.ok(baseline.publishableKeyMetadata.keys.every(x => !Object.hasOwn(x, "api_key")));
assert.deepEqual(baseline.hostinger.runtime.environmentVariableNames, []);
assert.equal(baseline.hostinger.backupSnapshots.files.snapshotId, "6b35c310");
assert.equal(baseline.hostinger.backupSnapshots.databases.length, 2);
assert.equal(baseline.hostinger.restoreHistoryCount, 0);


const secretPatterns = [
  /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}/,
  /gsk_[A-Za-z0-9_-]{20,}/,
  /gh[pousr]_[A-Za-z0-9_]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /sb_secret_[A-Za-z0-9_-]{20,}/,
];
const seen = new Set();
const functions = [];

for (const source of manifest.sourceFiles) {
  assert.match(source.path, /^source-bundle-0[1-3]\.json$/);
  assert.match(source.githubBlobSha, /^[a-f0-9]{40}$/);
  assert.equal(source.functions, 6);

  const filename = path.join(root, source.path);
  const raw = fs.readFileSync(filename);
  const gitBlobSha = createHash("sha1")
    .update(Buffer.concat([Buffer.from("blob " + raw.length + "\0"), raw]))
    .digest("hex");
  assert.equal(gitBlobSha, source.githubBlobSha, "Git blob hash mismatch: " + source.path);

  const chunk = JSON.parse(raw.toString("utf8"));
  assert.equal(chunk.schemaVersion, "1.0.0");
  assert.equal(chunk.sourceProject, manifest.sourceProject);
  assert.equal(chunk.region, manifest.region);
  assert.equal(chunk.capturedAt, manifest.capturedAt);
  assert.equal(chunk.functionCount, source.functions);
  assert.equal(chunk.functions.length, source.functions);

  for (const fn of chunk.functions) {
    assert.equal(fn.status, "ACTIVE");
    assert.equal(typeof fn.version, "number");
    assert.equal(typeof fn.verify_jwt, "boolean");
    assert.match(fn.deployed_bundle_sha256, /^[a-f0-9]{64}$/);
    assert.ok(Array.isArray(fn.files) && fn.files.length > 0);
    assert.ok(!seen.has(fn.slug), "Duplicate function slug: " + fn.slug);
    seen.add(fn.slug);

    const names = new Set();
    for (const file of fn.files) {
      assert.equal(typeof file.name, "string");
      assert.ok(file.name.length > 0);
      assert.ok(!names.has(file.name), "Duplicate file in " + fn.slug + ": " + file.name);
      names.add(file.name);
      assert.equal(typeof file.content, "string");
      assert.equal(file.character_count, file.content.length);
      for (const pattern of secretPatterns) {
        assert.equal(pattern.test(file.content), false,
          "Potential embedded credential pattern in " + fn.slug + "/" + file.name);
      }
    }
    functions.push(fn);
  }
}

assert.equal(seen.size, 18);
assert.equal(functions.length, manifest.activeFunctionCount);
const declared = new Map(manifest.functions.map(fn => [fn.slug, fn]));
assert.equal(declared.size, 18);
for (const fn of functions) {
  const row = declared.get(fn.slug);
  assert.ok(row, "Missing manifest function: " + fn.slug);
  assert.equal(row.version, fn.version, fn.slug + " version");
  assert.equal(row.verify_jwt, fn.verify_jwt, fn.slug + " verify_jwt");
  assert.equal(row.deployed_bundle_sha256, fn.deployed_bundle_sha256, fn.slug + " bundle SHA-256");
  assert.equal(row.fileCount, fn.files.length, fn.slug + " file count");
}
for (const row of manifest.functions) assert.ok(seen.has(row.slug), "Manifest-only function: " + row.slug);

assert.ok(manifest.limitations.some(x => /secret values are not included/i.test(x)));
assert.ok(manifest.limitations.some(x => /not a restore rehearsal/i.test(x)));

console.log("PASS: 18 active Production Edge Function bundles match the recovery manifest and Git blob hashes.");
console.log("PASS: versions, verify_jwt flags, provider bundle hashes, file counts and source contents are consistent.");
console.log("PASS: common embedded credential patterns were not found; this archive does not include provider secret values or prove a restore.");
