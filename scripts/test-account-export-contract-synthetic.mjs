import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
const fixture = readJson("governance/account-export-synthetic-fixtures-v1.json");
const matrix = readJson("governance/account-export-coverage-v1.json");
const schema = readJson("schemas/account-export-manifest-v1.schema.json");

assert.equal(fixture.syntheticOnly, true, "Only synthetic fixtures may be used by this test.");
assert.equal(fixture.fixtureId, "account-export-contract-synthetic");
assert.equal(matrix.sources.length, 22);
const unscopedDeviceResources = matrix.sources.find(source => source.id === "device_unscoped_resource_state");
assert.ok(unscopedDeviceResources, "Unscoped device resource state must be disclosed.");
assert.equal(unscopedDeviceResources.coverageStatus, "not_verified");
assert.equal(unscopedDeviceResources.environment, "device");
assert.ok(unscopedDeviceResources.sourceObjects.some(value => value.includes("einsteinminds.resource-directory.saved.v1")));
assert.ok(unscopedDeviceResources.sourceObjects.some(value => value.includes("einsteinminds.saved-resource-cache.v1")));


const forbiddenKeyPatterns = [
  /password/,
  /(?:^|)(?:access|refresh|id)?token$/,
  /secret/,
  /mfa/,
  /webauthn/,
  /(?:api|provider).*key/,
  /service.*role/,
  /^credential/
];
const normalizeKey = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const forbiddenNames = new Set(matrix.prohibitedExportFields.map(normalizeKey));

function isForbiddenKey(key) {
  const normalized = normalizeKey(key);
  return forbiddenNames.has(normalized) || forbiddenKeyPatterns.some(pattern => pattern.test(normalized));
}

function sanitize(value, parentPath = []) {
  if (Array.isArray(value)) return value.map(item => sanitize(item, parentPath));
  if (!value || typeof value !== "object") return value;
  const clean = {};
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = normalizeKey(key);
    const secretLikeNestedKey = normalizedKey === "key" &&
      parentPath.some(parent => ["provider","api","auth","service"].includes(normalizeKey(parent)));
    if (isForbiddenKey(key) || secretLikeNestedKey) continue;
    clean[key] = sanitize(child, [...parentPath, key]);
  }
  return clean;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function checksum(value) {
  return crypto.createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

function ownedRows(rows, key, subject) {
  return rows.filter(row => row[key] === subject).map(row => sanitize(row));
}

function safeRelationshipProjection(row) {
  return {
    relationshipId: row.relationshipId,
    relationshipType: row.relationshipType,
    status: row.status,
    decision: {
      decisionId: row.decision?.decisionId ?? null,
      status: row.decision?.status ?? null
    }
  };
}

const sourceScopes = {
  required_owner_data: new Set([
    "auth_identity","profile","cloud_workspace","ask_usage","entitlements",
    "paypal_subscription_metadata","institutional_access_request",
    "provider_directory_submission","resource_contribution_submission"
  ]),
  conditional_device: new Set(["parent_managed_device_state","ordinary_device_preferences"])
};

function classifySource(source) {
  if (sourceScopes.required_owner_data.has(source.id)) return "required_owner_data";
  if (sourceScopes.conditional_device.has(source.id)) return "conditional_device";
  if (source.environment === "staging_only") return "staging_only";
  if (source.coverageStatus === "credential_excluded") return "credential_exclusion";
  if (source.coverageStatus === "shared_not_personal" || source.coverageStatus === "unattributable") return "shared_nonpersonal";
  return "disclosed_exclusion";
}

function buildSyntheticArchive({ sourceFixture = fixture, deviceSnapshot = sourceFixture.deviceSnapshots.availableParentManaged } = {}) {
  const subject = sourceFixture.authenticatedContext?.subject;
  if (!subject) throw new Error("Missing verified synthetic Auth subject.");
  const requestedSubject = sourceFixture.request?.requestedAccountSubject;
  if (requestedSubject && requestedSubject !== subject) {
    throw new Error("Requested account does not match authenticated subject.");
  }

  const principal = sourceFixture.principals.find(item => item.subject === subject);
  if (!principal) throw new Error("Authenticated synthetic principal not found.");

  const profile = sourceFixture.records.profiles.find(row => row.userId === subject);
  const workspace = sourceFixture.records.workspaces.find(row => row.userId === subject);
  const cloudState = workspace ? sanitize(workspace.state) : null;
  const cloudStateLength = workspace ? JSON.stringify(workspace.state).length : 0;
  const parentManaged = principal.accountType === "parent_managed_learner";
  const validDevice = deviceSnapshot && deviceSnapshot.ownerSubject === subject ? deviceSnapshot : null;

  const payload = {
    authIdentity: sanitize({
      subject: principal.subject,
      email: principal.email,
      linkedProviders: principal.linkedProviders
    }),
    profile: profile ? sanitize(profile) : null,
    workspace: {
      cloud: workspace ? { revision: workspace.revision, state: cloudState } : null,
      device: validDevice ? {
        revision: validDevice.revision,
        parentLocalState: sanitize(validDevice.parentLocalState)
      } : null,
      reconciliation: validDevice ? "both_snapshots_preserved_without_last_write_wins" : "device_snapshot_unavailable"
    },
    devicePreferences: validDevice ? sanitize(validDevice.ordinaryPreferences ?? null) : null,
    askUsage: ownedRows(sourceFixture.records.askUsage, "userId", subject),
    entitlements: ownedRows(sourceFixture.records.entitlements, "userId", subject),
    subscriptionMetadata: ownedRows(sourceFixture.records.subscriptions, "userId", subject),
    institutionalRequests: ownedRows(sourceFixture.records.institutionalRequests, "userId", subject),
    providerSubmissions: ownedRows(sourceFixture.records.providerSubmissions, "ownerId", subject),
    resourceContributions: {
      submissions: ownedRows(sourceFixture.records.contributionSubmissions, "contributorId", subject),
      audit: ownedRows(sourceFixture.records.contributionAudit, "contributorId", subject)
    }
  };

  const sectionSourceIds = {
    authIdentity: "auth_identity",
    profile: "profile",
    workspace: "cloud_workspace",
    devicePreferences: "ordinary_device_preferences",
    askUsage: "ask_usage",
    entitlements: "entitlements",
    subscriptionMetadata: "paypal_subscription_metadata",
    institutionalRequests: "institutional_access_request",
    providerSubmissions: "provider_directory_submission",
    resourceContributions: "resource_contribution_submission"
  };
  const includedCategories = Object.keys(payload);
  const itemCounts = {
    authIdentity: payload.authIdentity ? 1 : 0,
    profile: payload.profile ? 1 : 0,
    workspace: payload.workspace.cloud ? 1 : 0,
    devicePreferences: payload.devicePreferences ? 1 : 0,
    askUsage: payload.askUsage.length,
    entitlements: payload.entitlements.length,
    subscriptionMetadata: payload.subscriptionMetadata.length,
    institutionalRequests: payload.institutionalRequests.length,
    providerSubmissions: payload.providerSubmissions.length,
    resourceContributions: payload.resourceContributions.submissions.length + payload.resourceContributions.audit.length,
    parentManagedDeviceState: payload.workspace.device ? 1 : 0
  };

  const sourceStatuses = matrix.sources.map(source => {
    const scope = classifySource(source);
    let status = "not_applicable";
    let itemCount = 0;
    let disclosure = "";

    if (scope === "required_owner_data") {
      const category = Object.entries(sectionSourceIds).find(([, sourceId]) => sourceId === source.id)?.[0];
      itemCount = category ? itemCounts[category] : 0;
      status = itemCount > 0 ? "completed" : "failed";
      if (source.id === "resource_contribution_submission") {
        itemCount = itemCounts.resourceContributions;
        status = itemCount > 0 ? "completed" : "failed";
      }
      if (source.id === "cloud_workspace" && cloudStateLength > matrix.workspacePersistence.clientWorkspaceStringLengthLimit) {
        status = "failed";
        disclosure = "Cloud workspace exceeds the client sync size limit; a complete receipt is blocked.";
      }
      if (status === "failed" && !disclosure) disclosure = "Required owner-scoped source was not available in this synthetic fixture.";
    } else if (source.id === "parent_managed_device_state") {
      itemCount = itemCounts.parentManagedDeviceState;
      status = !parentManaged ? "not_applicable" : validDevice?.parentLocalState ? "completed" : "pending";
      if (status !== "completed" && parentManaged) disclosure = "Parent-managed device state was not contributed by the authenticated device.";
    } else if (source.id === "ordinary_device_preferences") {
      itemCount = payload.devicePreferences ? 1 : 0;
      status = payload.devicePreferences ? "completed" : "not_applicable";
    } else if (scope === "credential_exclusion") {
      status = "retained";
      disclosure = "Managed authentication/security credentials are excluded from the archive.";
    } else if (scope === "staging_only") {
      status = "not_applicable";
      disclosure = "This source was staging-only in the observed baseline and is not represented as production account data.";
    } else if (scope === "shared_nonpersonal") {
      status = "not_applicable";
      disclosure = "Shared, unattributable or globally scoped records are outside the personal archive payload.";
    } else if (scope === "disclosed_exclusion") {
      status = "unverified";
      disclosure = "External processor, operational-log or backup coverage is not verified and is disclosed outside the archive payload.";
    }

    return { sourceId: source.id, scope, status, itemCount, disclosure };
  });

  const requiredSourcesComplete = sourceStatuses
    .filter(item => item.scope === "required_owner_data")
    .every(item => item.status === "completed");
  const deviceSource = sourceStatuses.find(item => item.sourceId === "parent_managed_device_state");
  const deviceRequirementSatisfied = !parentManaged || deviceSource?.status === "completed";
  const workspaceWithinSyncLimit = cloudStateLength <= matrix.workspacePersistence.clientWorkspaceStringLengthLimit;
  const overallStatus = requiredSourcesComplete && deviceRequirementSatisfied && workspaceWithinSyncLimit ? "complete" : "incomplete";

  const sha256Checksums = Object.fromEntries(
    Object.entries(payload).map(([key, value]) => [key, checksum(value)])
  );
  const excludedCategories = sourceStatuses.filter(item => item.scope !== "required_owner_data" && item.scope !== "conditional_device").map(item => item.sourceId);
  const disclosures = sourceStatuses.filter(item => item.disclosure).map(item => item.sourceId + ": " + item.disclosure);

  return {
    manifest: {
      schemaVersion: "1.0.0",
      exportRequestId: sourceFixture.request.exportRequestId,
      generatedAt: sourceFixture.request.generatedAt,
      accountScope: {
        identitySource: "verified_auth_context_only",
        subjectRef: subject,
        completenessScope: "application_controlled_account_data"
      },
      status: overallStatus,
      includedCategories,
      excludedCategories,
      perSourceStatus: sourceStatuses,
      itemCounts,
      sha256Checksums,
      disclosures
    },
    payload
  };
}

function verifyChecksums(archive) {
  return Object.entries(archive.manifest.sha256Checksums).every(([key, expected]) =>
    Object.hasOwn(archive.payload, key) && checksum(archive.payload[key]) === expected
  );
}

function assertManifestShape(manifest) {
  assert.equal(schema.additionalProperties, false);
  for (const key of schema.required) assert.ok(Object.hasOwn(manifest, key), "Manifest missing required field: " + key);
  assert.ok(["complete","incomplete"].includes(manifest.status));
  assert.equal(manifest.accountScope.identitySource, "verified_auth_context_only");
  assert.equal(manifest.accountScope.completenessScope, "application_controlled_account_data");
  assert.equal(manifest.perSourceStatus.length, matrix.sources.length);
  const knownStatuses = new Set(matrix.archiveContract.categoryStatuses);
  for (const item of manifest.perSourceStatus) assert.ok(knownStatuses.has(item.status), item.sourceId + " has an unsupported status.");
  for (const [key, digest] of Object.entries(manifest.sha256Checksums)) {
    assert.match(digest, /^[a-f0-9]{64}$/, "Invalid SHA-256 for " + key);
  }
}

const archive = buildSyntheticArchive();
assertManifestShape(archive.manifest);
assert.equal(archive.manifest.status, "complete", "A fully reconciled synthetic owner-scoped export should complete within its declared scope.");
assert.equal(archive.manifest.accountScope.subjectRef, fixture.authenticatedContext.subject);
assert.equal(archive.manifest.perSourceStatus.length, 22);
assert.deepEqual(
  new Set(archive.manifest.perSourceStatus.map(item => item.sourceId)),
  new Set(matrix.sources.map(item => item.id)),
  "Every matrix source must have an explicit manifest status."
);
assert.equal(verifyChecksums(archive), true, "Manifest checksums must verify against the payload.");

const exportedText = JSON.stringify(archive.payload);
for (const sentinel of fixture.secretSentinels) assert.equal(exportedText.includes(sentinel), false, "Secret sentinel leaked: " + sentinel);
assert.equal(exportedText.includes("Private note B"), false, "Another user's workspace leaked.");
assert.equal(exportedText.includes("learner-b@example.invalid"), false, "Another user's identity leaked.");
assert.equal(exportedText.includes("Private biography B"), false, "Another user's provider submission leaked.");
assert.equal(exportedText.includes("Private resource B"), false, "Another user's contribution leaked.");

assert.equal(archive.payload.providerSubmissions.length, 1);
assert.equal(archive.payload.providerSubmissions[0].biography, "Synthetic biography A");
assert.deepEqual(archive.payload.providerSubmissions[0].languages, ["English","Spanish"]);
assert.deepEqual(archive.payload.providerSubmissions[0].subjects, ["Mathematics"]);
assert.deepEqual(archive.payload.providerSubmissions[0].learningStages, ["Primary"]);
assert.equal(archive.payload.resourceContributions.submissions[0].records[0].title, "Synthetic resource A");
assert.equal(archive.payload.resourceContributions.audit[0].event, "submitted");
assert.equal(archive.payload.workspace.device.parentLocalState.learnerNotes[0].id, "device-note-a");
assert.equal(archive.payload.workspace.reconciliation, "both_snapshots_preserved_without_last_write_wins");

const relationship = fixture.records.tenantRelationships[0];
const safeRelationship = safeRelationshipProjection(relationship);
assert.deepEqual(Object.keys(safeRelationship).sort(), ["decision","relationshipId","relationshipType","status"]);
assert.equal(JSON.stringify(safeRelationship).includes("Third Party Learner"), false);
assert.equal(JSON.stringify(safeRelationship).includes("third-party@example.invalid"), false);
assert.equal(JSON.stringify(safeRelationship).includes("Third Party Reviewer"), false);
assert.equal(archive.manifest.perSourceStatus.find(item => item.sourceId === "tenant_relationships").status, "not_applicable",
  "Staging-only tenant data must not be represented as production export content.");

const tampered = structuredClone(archive);
tampered.payload.profile.displayName = "Changed after manifest";
assert.equal(verifyChecksums(tampered), false, "Payload modification must invalidate the recorded checksum.");

const missingDevice = buildSyntheticArchive({ deviceSnapshot: null });
assert.equal(missingDevice.manifest.status, "incomplete", "Parent-managed export without current device state must be incomplete.");
assert.equal(missingDevice.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");

const oversizedFixture = structuredClone(fixture);
oversizedFixture.records.workspaces.find(row => row.userId === fixture.authenticatedContext.subject).state.largeSyntheticField = "x".repeat(matrix.workspacePersistence.clientWorkspaceStringLengthLimit + 1);
const oversized = buildSyntheticArchive({ sourceFixture: oversizedFixture });
assert.equal(oversized.manifest.status, "incomplete", "Oversized workspace must not receive a complete receipt.");
assert.equal(oversized.manifest.perSourceStatus.find(item => item.sourceId === "cloud_workspace").status, "failed");

const wrongAccountFixture = structuredClone(fixture);
wrongAccountFixture.request.requestedAccountSubject = "synthetic-user-b";
assert.throws(
  () => buildSyntheticArchive({ sourceFixture: wrongAccountFixture }),
  /does not match authenticated subject/,
  "A user-supplied account selector must not override the authenticated subject."
);

const wrongDevice = buildSyntheticArchive({
  deviceSnapshot: { ...fixture.deviceSnapshots.availableParentManaged, ownerSubject: "synthetic-user-b" }
});
assert.equal(wrongDevice.manifest.status, "incomplete", "A device snapshot for another principal must not satisfy reconciliation.");
assert.equal(wrongDevice.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");

assert.ok(archive.manifest.disclosures.some(item => item.startsWith("runtime_logs:")));
assert.ok(archive.manifest.disclosures.some(item => item.startsWith("external_ai_processors:")));
assert.ok(archive.manifest.disclosures.some(item => item.startsWith("storage_and_backups:")));
assert.ok(archive.manifest.perSourceStatus.some(item => item.status === "retained" && item.scope === "credential_exclusion"));
assert.ok(archive.manifest.excludedCategories.includes("shared_catalogue"));
assert.ok(archive.manifest.excludedCategories.includes("paypal_webhook_ledger"));

console.log("Synthetic account-export contract passed: authenticated identity, 21-source manifest coverage, owner isolation, third-party redaction, device reconciliation, oversized-state failure, complete own submission payloads, secret exclusion and SHA-256 tamper detection.");
