import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifestPath = path.join(root, "supabase/releases/r42-staging-2026-12-23/source-reconciliation-manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const entries = manifest.exactAppliedStagingMigrationSources;
const expected = { total: 52, exactMainMatches: 14, sameNameDifferentContent: 1, noExactMatch: 37 };
const errors = [];
const fail = (message) => errors.push(message);

function gitBlobSha(buffer) {
  return createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
}

function listSqlFiles(directory) {
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...listSqlFiles(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".sql")) found.push(full);
  }
  return found;
}

if (manifest.schemaVersion !== "1.0.0") fail("Unexpected manifest schema version.");
if (manifest.stagingMigrationCount !== expected.total || entries.length !== expected.total) {
  fail("The manifest does not declare the complete 52-source staging migration set.");
}
if (manifest.sourceParity?.productionPromotionSafe !== false) fail("Manifest promotion safety flag must remain false.");
if (manifest.sourceParity?.completeOrderedReplayChain !== false) fail("Manifest must not overstate a completed replay chain.");

const versions = entries.map((entry) => entry.version);
if (new Set(versions).size !== versions.length) fail("Duplicate staging migration versions found.");
if (versions.some((value, index) => index > 0 && value <= versions[index - 1])) {
  fail("Staging migration sources are not strictly ordered by version.");
}

const archiveDir = path.join(root, "supabase/releases/r42-staging-2026-12-23/exact-migration-sources");
const archiveFiles = readdirSync(archiveDir).filter((name) => name.endsWith(".sql")).sort();
const listedFiles = entries.map((entry) => path.basename(entry.path)).sort();
if (JSON.stringify(archiveFiles) !== JSON.stringify(listedFiles)) {
  fail("Archive directory contents do not exactly match the manifest source set.");
}

for (const entry of entries) {
  const expectedFileName = entry.version + "_" + entry.name + ".sql";
  if (path.basename(entry.path) !== expectedFileName) {
    fail("Version/name/path mismatch: " + entry.path);
    continue;
  }
  const fullPath = path.join(root, entry.path);
  const buffer = readFileSync(fullPath);
  if (buffer.length !== entry.bytes) fail("Byte-size mismatch: " + entry.path);
  if (gitBlobSha(buffer) !== entry.gitBlobSha) fail("Git blob SHA mismatch: " + entry.path);
}

const canonicalFiles = [
  ...listSqlFiles(path.join(root, "supabase/migrations")),
  ...listSqlFiles(path.join(root, "supabase/r42")),
];
const canonical = canonicalFiles.map((fullPath) => {
  const buffer = readFileSync(fullPath);
  return {
    path: path.relative(root, fullPath).split(path.sep).join("/"),
    sha: gitBlobSha(buffer),
    name: path.basename(fullPath).replace(/^\d{14}_/, "").replace(/\.sql$/i, ""),
  };
});
const canonicalHashes = new Set(canonical.map((item) => item.sha));
const canonicalMigrationNames = new Set(
  canonical.filter((item) => item.path.startsWith("supabase/migrations/")).map((item) => item.name),
);
const exactMatches = entries.filter((entry) => canonicalHashes.has(entry.gitBlobSha));
const remaining = entries.filter((entry) => !canonicalHashes.has(entry.gitBlobSha));
const sameNameDifferentContent = remaining.filter((entry) => canonicalMigrationNames.has(entry.name));
const noExactMatch = remaining.filter((entry) => !canonicalMigrationNames.has(entry.name));

if (exactMatches.length !== expected.exactMainMatches) {
  fail("Current-main exact blob match count changed: expected " + expected.exactMainMatches + ", found " + exactMatches.length + ".");
}
if (sameNameDifferentContent.length !== expected.sameNameDifferentContent) {
  fail("Same-name/different-content count changed: expected " + expected.sameNameDifferentContent + ", found " + sameNameDifferentContent.length + ".");
}
if (noExactMatch.length !== expected.noExactMatch) {
  fail("No-exact-match count changed: expected " + expected.noExactMatch + ", found " + noExactMatch.length + ".");
}

const report = {
  manifestDate: manifest.snapshotDate,
  stagingProjectRef: manifest.environment?.stagingProjectRef,
  productionProjectRef: manifest.environment?.productionProjectRef,
  archivedSources: entries.length,
  orderedVersions: versions.length,
  archiveHashesVerified: errors.filter((item) => item.includes("SHA mismatch")).length === 0,
  currentMainComparison: {
    exactBlobMatches: exactMatches.length,
    sameNameDifferentContent: sameNameDifferentContent.map((item) => ({ version: item.version, name: item.name })),
    noExactMatch: noExactMatch.length,
  },
  errors,
};

if (errors.length) {
  console.error(JSON.stringify(report, null, 2));
  process.exitCode = 1;
} else {
  console.log("R42_MIGRATION_MANIFEST_PASS");
  console.log(JSON.stringify(report, null, 2));
}
