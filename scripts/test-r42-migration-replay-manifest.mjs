import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifestPath = path.join(root, "supabase/releases/r42-staging-2026-12-23/source-reconciliation-manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const entries = manifest.exactAppliedStagingMigrationSources;
const expected = { total: 52, versionedMigrationMatches: 13, supportModuleMatches: 7, sameNameDifferentContent: 1, noExactMatch: 31 };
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
if (manifest.sourceParity?.completeOrderedReplayChain !== true) fail("Manifest must record the completed clean-room replay.");
if (manifest.sourceParity?.cleanRoomFullChainReplayValidated !== true) fail("Manifest must record clean-room full-chain validation.");

const replayEvidence = manifest.cleanRoomReplayEvidence;
if (replayEvidence?.status !== "passed" || replayEvidence?.migrationCount !== expected.total) {
  fail("Clean-room replay evidence is missing or does not cover all 52 migrations.");
}
if (!Number.isInteger(replayEvidence?.workflowRunId) || replayEvidence?.stepsFailed !== 0) {
  fail("Clean-room replay workflow evidence is incomplete or records failures.");
}
if (replayEvidence?.hostedStagingModified !== false || replayEvidence?.productionModified !== false) {
  fail("Clean-room replay evidence must confirm hosted environments were not modified.");
}

const production = manifest.productionReconciliation;
if (production?.readOnly !== true || production?.hostedDatabaseModified !== false) {
  fail("Production reconciliation must remain explicitly read-only.");
}
if (production?.appliedMigrationCount !== 29 || production?.applicationTables?.total !== 24) {
  fail("Production reconciliation snapshot no longer matches the verified migration/table inventory.");
}
if (production?.applicationTables?.rlsEnabled !== 24 || production?.applicationTables?.rlsMissing !== 0) {
  fail("Production reconciliation must retain the verified RLS coverage snapshot.");
}
if (production?.geaCoreSchema?.tenantRegistry !== false
  || production?.geaCoreSchema?.learningEvidenceEvents !== false
  || production?.geaCoreSchema?.accountClosure !== false
  || production?.geaCoreSchema?.restoreReplay !== false) {
  fail("Production reconciliation must not overstate GEA schema deployment.");
}

const registryParity = production?.curriculumRegistryParity;
if (registryParity?.exactProductionToCanonicalMatch !== true
  || registryParity?.stagingToCanonicalMatch !== false
  || registryParity?.canonicalMainMd5 !== registryParity?.productionAppliedSqlMd5
  || registryParity?.canonicalMainChars !== registryParity?.productionAppliedSqlChars) {
  fail("Production curriculum registry SQL must match the recorded canonical main migration, not the staging variant.");
}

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
const canonicalMigrationNames = new Set(
  canonical.filter((item) => item.path.startsWith("supabase/migrations/")).map((item) => item.name),
);
const matchesFor = (entry) => canonical.filter((item) => item.sha === entry.gitBlobSha);
const exactEntries = entries.map((entry) => ({ entry, matches: matchesFor(entry) }));
const versionedMigrationMatches = exactEntries.filter((item) =>
  item.matches.some((match) => match.path.startsWith("supabase/migrations/")),
);
const supportModuleMatches = exactEntries.filter((item) =>
  !item.matches.some((match) => match.path.startsWith("supabase/migrations/"))
  && item.matches.some((match) => match.path.startsWith("supabase/r42/")),
);
const remaining = exactEntries.filter((item) => item.matches.length === 0);
const sameNameDifferentContent = remaining.filter((item) => canonicalMigrationNames.has(item.entry.name));
const noExactMatch = remaining.filter((item) => !canonicalMigrationNames.has(item.entry.name));

if (versionedMigrationMatches.length !== expected.versionedMigrationMatches) {
  fail("Versioned migration exact-match count changed: expected " + expected.versionedMigrationMatches + ", found " + versionedMigrationMatches.length + ".");
}
if (supportModuleMatches.length !== expected.supportModuleMatches) {
  fail("R42 support-module exact-match count changed: expected " + expected.supportModuleMatches + ", found " + supportModuleMatches.length + ".");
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
    versionedMigrationExactMatches: versionedMigrationMatches.map((item) => ({
      version: item.entry.version,
      name: item.entry.name,
      currentPaths: item.matches.map((match) => match.path),
    })),
    supportModuleExactMatches: supportModuleMatches.map((item) => ({
      version: item.entry.version,
      name: item.entry.name,
      currentPaths: item.matches.map((match) => match.path),
    })),
    sameNameDifferentContent: sameNameDifferentContent.map((item) => ({ version: item.entry.version, name: item.entry.name })),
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
