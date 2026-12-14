import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_EXPORT_SOURCE_IDS,
  buildAccountExportArchive,
  verifyAccountExportArchive,
} from "../supabase/functions/_shared/account-export-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
const fixture = readJson("governance/account-export-synthetic-fixtures-v1.json");
const matrix = readJson("governance/account-export-coverage-v1.json");
const schema = readJson("schemas/account-export-manifest-v1.schema.json");

assert.equal(fixture.syntheticOnly, true, "Only synthetic fixtures may be used by this test.");
assert.equal(fixture.fixtureId, "account-export-contract-synthetic");
assert.equal(matrix.sources.length, 22);
assert.deepEqual(ACCOUNT_EXPORT_SOURCE_IDS, matrix.sources.map(source => source.id));

// Provider routes are now source/deployment-verified, but provider-held copies,
// live account settings and retrieval/deletion evidence remain unverified.
const externalAi = matrix.sources.find(source => source.id === "external_ai_processors");
assert.ok(externalAi, "The external AI processor category must remain in the coverage matrix.");
assert.equal(externalAi.coverageStatus, "external_unavailable",
  "Unverified provider-held copies must never be represented as exported.");
assert.ok(externalAi.sourceObjects.some(value => value.includes("production Supabase Edge Function inventory")
  && value.includes("agent v86") && value.includes("agent-tutor-preview v74")),
  "Both deployed inference functions must be identified with their active versions.");
assert.ok(externalAi.sourceObjects.some(value => value.includes("supabase/functions/agent/index.ts")),
  "The tracked Agent inference source must be identified.");
assert.ok(externalAi.sourceObjects.some(value => value.includes("einstein-gpu.mjs")
  && value.includes("Cloudflare Workers AI")), "The optional Cloudflare Tutor route must be identified.");
assert.ok(externalAi.existingCoverage.includes("28,000 characters"),
  "The optional extracted-document content boundary must be documented.");
assert.ok(externalAi.existingCoverage.includes("actual configured endpoint")
  && externalAi.existingCoverage.includes("were not accessible"),
  "Source-level route evidence must not be mistaken for current provider configuration or retention proof.");
assert.ok(externalAi.requiredTreatment.includes("external_unavailable")
  && externalAi.requiredTreatment.includes("Before any completeness or deletion claim"),
  "Provider-held copies must remain outside completeness/deletion claims until account-specific settings, contracts and retrieval evidence are verified.");
assert.equal(externalAi.processorEvidence.deployedFunctions.bothBundlesMatchTrackedSource, true);
assert.equal(externalAi.processorEvidence.normalInferenceRoute.actualConfiguredEndpointVerified, false);
assert.equal(externalAi.processorEvidence.optionalWorkersAI.actualFlagsAndCredentialsVerified, false);
const runtimeLogs = matrix.sources.find(source => source.id === "runtime_logs");
const storageBackups = matrix.sources.find(source => source.id === "storage_and_backups");
assert.equal(runtimeLogs.coverageStatus, "not_verified");
assert.equal(storageBackups.coverageStatus, "not_verified");

function makeSourceResults(sourceFixture = fixture, deviceSnapshot = sourceFixture.deviceSnapshots.availableParentManaged) {
  return {
    auth_identity: { state: "loaded", records: sourceFixture.principals },
    profile: { state: "loaded", records: sourceFixture.records.profiles },
    cloud_workspace: { state: "loaded", records: sourceFixture.records.workspaces },
    parent_managed_device_state: {
      state: "loaded",
      records: deviceSnapshot ? [deviceSnapshot] : [],
    },
    ordinary_device_preferences: {
      state: "loaded",
      records: deviceSnapshot ? [{
        ownerSubject: deviceSnapshot.ownerSubject,
        preferences: deviceSnapshot.ordinaryPreferences,
      }] : [],
    },
    ask_usage: { state: "loaded", records: sourceFixture.records.askUsage },
    entitlements: { state: "loaded", records: sourceFixture.records.entitlements },
    paypal_subscription_metadata: { state: "loaded", records: sourceFixture.records.subscriptions },
    institutional_access_request: { state: "loaded", records: sourceFixture.records.institutionalRequests },
    provider_directory_submission: { state: "loaded", records: sourceFixture.records.providerSubmissions },
    resource_contribution_submission: {
      state: "loaded",
      submissions: sourceFixture.records.contributionSubmissions,
      items: sourceFixture.records.contributionItems ?? [],
      audit: sourceFixture.records.contributionAudit,
    },
  };
}

function makeInput({ sourceFixture = fixture, deviceSnapshot = sourceFixture.deviceSnapshots.availableParentManaged, request } = {}) {
  return {
    authContext: {
      verified: true,
      subject: sourceFixture.authenticatedContext.subject,
    },
    request: request ?? {
      exportRequestId: sourceFixture.request.exportRequestId,
      generatedAt: sourceFixture.request.generatedAt,
    },
    sourceResults: makeSourceResults(sourceFixture, deviceSnapshot),
  };
}

function assertManifestShape(manifest) {
  assert.equal(schema.additionalProperties, false);
  for (const key of schema.required) {
    assert.ok(Object.hasOwn(manifest, key), "Manifest missing required field: " + key);
  }
  assert.ok(["complete", "incomplete"].includes(manifest.status));
  assert.equal(manifest.accountScope.identitySource, "verified_auth_context_only");
  assert.equal(manifest.accountScope.completenessScope, "application_controlled_account_data");
  assert.equal(manifest.perSourceStatus.length, matrix.sources.length);
  const knownStatuses = new Set(matrix.archiveContract.categoryStatuses);
  for (const item of manifest.perSourceStatus) {
    assert.ok(knownStatuses.has(item.status), item.sourceId + " has an unsupported status.");
    assert.ok(["required_owner_data", "conditional_device", "staging_only", "shared_nonpersonal", "credential_exclusion", "disclosed_exclusion"].includes(item.scope));
  }
  for (const digest of Object.values(manifest.sha256Checksums)) {
    assert.match(digest, /^[a-f0-9]{64}$/, "Invalid SHA-256 checksum.");
  }
}

const archive = await buildAccountExportArchive(makeInput());
assertManifestShape(archive.manifest);
assert.equal(archive.manifest.status, "incomplete", "Unversioned workspace JSON must block a complete receipt even when all fixtures are present.");
const unscopedResourceStatus = archive.manifest.perSourceStatus.find(item => item.sourceId === "device_unscoped_resource_state");
assert.equal(unscopedResourceStatus.scope, "disclosed_exclusion");
assert.equal(unscopedResourceStatus.status, "unverified");
assert.equal(unscopedResourceStatus.itemCount, 0);
assert.ok(unscopedResourceStatus.disclosure.includes("einsteinminds.resource-directory.saved.v1"));
assert.ok(unscopedResourceStatus.disclosure.includes("einsteinminds.saved-resource-cache.v1"));
assert.ok(unscopedResourceStatus.disclosure.includes("bounded to 400 entries"));
assert.ok(archive.manifest.excludedCategories.includes("device_unscoped_resource_state"));
assert.equal(JSON.stringify(archive.payload).includes("einsteinminds.resource-directory.saved.v1"), false);
assert.equal(JSON.stringify(archive.payload).includes("einsteinminds.saved-resource-cache.v1"), false);
const cloudWorkspaceStatus = archive.manifest.perSourceStatus.find(item => item.sourceId === "cloud_workspace");
assert.equal(cloudWorkspaceStatus.status, "unverified");
assert.ok(cloudWorkspaceStatus.disclosure.includes("workspace.schemaValidation"));
assert.ok(cloudWorkspaceStatus.disclosure.includes("validated, unverified, malformed and unknown paths"));
assert.ok(!cloudWorkspaceStatus.disclosure.includes("validates only traced preference, focus"));
assert.equal(archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "unverified");
assert.equal(archive.manifest.perSourceStatus.find(item => item.sourceId === "ordinary_device_preferences").status, "unverified");
assert.equal(archive.manifest.accountScope.subjectRef, fixture.authenticatedContext.subject);
assert.equal(archive.manifest.perSourceStatus.length, 22);
assert.deepEqual(
  new Set(archive.manifest.perSourceStatus.map(item => item.sourceId)),
  new Set(matrix.sources.map(item => item.id)),
  "Every matrix source must receive an explicit manifest status."
);
assert.equal(await verifyAccountExportArchive(archive), true, "All payload checksums must verify.");

const exportedText = JSON.stringify(archive.payload);
for (const sentinel of fixture.secretSentinels) {
  assert.equal(exportedText.includes(sentinel), false, "Secret sentinel leaked: " + sentinel);
}
assert.equal(exportedText.includes("Private note B"), false, "Another user's workspace leaked.");
assert.equal(exportedText.includes("learner-b@example.invalid"), false, "Another user's identity leaked.");
assert.equal(exportedText.includes("Private biography B"), false, "Another user's provider submission leaked.");
assert.equal(exportedText.includes("Private resource B"), false, "Another user's contribution leaked.");
assert.equal(exportedText.includes("Private contribution item B"), false, "Another user's contribution item leaked.");
assert.equal(exportedText.includes("Third Party Reviewer"), false, "A third-party reviewer identity leaked.");

assert.equal(archive.payload.providerSubmissions.length, 1);
assert.equal(archive.payload.providerSubmissions[0].biography, "Synthetic biography A");
assert.deepEqual(archive.payload.providerSubmissions[0].languages, ["English", "Spanish"]);
assert.deepEqual(archive.payload.providerSubmissions[0].subjects, ["Mathematics"]);
assert.deepEqual(archive.payload.providerSubmissions[0].learningStages, ["Primary"]);
assert.equal(archive.payload.resourceContributions.submissions[0].records[0].title, "Synthetic resource A");
assert.equal(archive.payload.resourceContributions.items[0].title, "Synthetic contribution item A");
assert.equal(archive.payload.resourceContributions.audit[0].event, "submitted");
assert.equal(archive.payload.resourceContributions.audit[0].reviewerName, undefined);
assert.equal(archive.payload.workspace.device.parentLocalState.learnerNotes[0].id, "device-note-a");
assert.equal(archive.payload.workspace.reconciliation, "cloud_and_current_device_snapshots_preserved_without_last_write_wins");
assert.equal(archive.payload.workspace.schemaValidation.schemaVersion, "1.0.0");
assert.equal(archive.payload.workspace.schemaValidation.status, "partial");
assert.equal(archive.payload.workspace.schemaValidation.complete, false);
assert.equal(archive.payload.workspace.schemaValidation.sources.cloud.complete, false);
assert.equal(archive.payload.workspace.schemaValidation.sources.device.complete, false);
assert.ok(archive.payload.workspace.schemaValidation.sources.cloud.unverifiedPaths.includes("askThreads"),
  "Conversation records remain unverified until every message variant is fully traced.");

assert.equal(archive.manifest.perSourceStatus.find(item => item.sourceId === "tenant_relationships").status, "not_applicable",
  "Staging-only tenant data must not be represented as production export content.");
const learningEvidenceSource = archive.manifest.perSourceStatus.find(
  item => item.sourceId === "learning_evidence_and_consent"
);
assert.equal(learningEvidenceSource.scope, "staging_only");
assert.equal(learningEvidenceSource.status, "not_applicable");
assert.match(learningEvidenceSource.disclosure, /absent from the production application catalog/i);
assert.match(learningEvidenceSource.disclosure, /gated off in the production frontend/i);
assert.match(learningEvidenceSource.disclosure, /eligibility sources/i);
const ageAssuranceSource = archive.manifest.perSourceStatus.find(
  item => item.sourceId === "age_assurance_records"
);
assert.equal(ageAssuranceSource.scope, "staging_only");
assert.equal(ageAssuranceSource.status, "not_applicable");
assert.match(ageAssuranceSource.disclosure, /k-ID age\/family assurance/i);
assert.match(ageAssuranceSource.disclosure, /separately governed sensitive category/i);
assert.ok(archive.manifest.disclosures.some(item => item.startsWith("runtime_logs:")));
assert.ok(archive.manifest.disclosures.some(item => item.startsWith("external_ai_processors:")));
assert.ok(archive.manifest.disclosures.some(item => item.startsWith("storage_and_backups:")));
assert.ok(archive.manifest.perSourceStatus.some(item => item.status === "retained" && item.scope === "credential_exclusion"));
assert.ok(archive.manifest.excludedCategories.includes("shared_catalogue"));
assert.ok(archive.manifest.excludedCategories.includes("paypal_webhook_ledger"));

// Unknown future learner content is preserved in the preview payload but
// cannot be represented as a verified, complete archive before a schema gate.
const futureFixture = structuredClone(fixture);
futureFixture.records.workspaces.find(row => row.userId === fixture.authenticatedContext.subject).state.futureLearnerContent = {
  draft: "A new learner-authored field added after schema v1",
};
futureFixture.deviceSnapshots.availableParentManaged.parentLocalState.futureLearningRecord = {
  response: "A future device-only learning record",
};
const futureSchemaArchive = await buildAccountExportArchive(makeInput({ sourceFixture: futureFixture }));
assert.equal(futureSchemaArchive.manifest.status, "incomplete");
assert.equal(
  futureSchemaArchive.manifest.perSourceStatus.find(item => item.sourceId === "cloud_workspace").status,
  "unverified"
);
assert.equal(
  futureSchemaArchive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status,
  "unverified"
);
assert.equal(
  futureSchemaArchive.payload.workspace.cloud.state.futureLearnerContent.draft,
  "A new learner-authored field added after schema v1",
  "Unknown cloud learner content is retained for review rather than silently dropped."
);
assert.equal(
  futureSchemaArchive.payload.workspace.device.parentLocalState.futureLearningRecord.response,
  "A future device-only learning record",
  "Unknown device-only learner content is retained for review rather than silently dropped."
);
assert.ok(
  futureSchemaArchive.payload.workspace.schemaValidation.sources.cloud.unknownPaths.includes("state.futureLearnerContent"),
  "Unknown future cloud learner fields must be explicitly reported by workspace schema v1."
);
assert.ok(
  futureSchemaArchive.payload.workspace.schemaValidation.sources.device.unknownPaths.includes("state.futureLearningRecord"),
  "Unknown future device learner fields must be explicitly reported by workspace schema v1."
);
assert.equal(futureSchemaArchive.payload.workspace.schemaValidation.complete, false);

// Mixed-scope workspace sections are omitted, while owned learning data and
// harmless settings remain. The manifest stays incomplete until all other
// nested workspace structures are version-validated.
const mixedScopeFixture = structuredClone(fixture);
const mixedDeviceState = mixedScopeFixture.deviceSnapshots.availableParentManaged.parentLocalState;
mixedDeviceState.guestSaved = [{ id: "guest-save-from-device-store" }];
mixedScopeFixture.deviceSnapshots.availableParentManaged.ordinaryPreferences.guestSaved = [
  { id: "guest-save-from-shared-preferences" },
];
mixedDeviceState.user = {
  displayName: "Device learner",
  notes: { folders: [], notes: [{
    id: "note-locked-device", folder: "", title: "Device note", html: "<p>Keep this device note.</p>",
    tags: ["personal"], pinned: false,
    locked: { salt: "DEVICE_NOTE_LOCK_SALT_SENTINEL", hash: "DEVICE_NOTE_LOCK_HASH_SENTINEL" },
    created: 1797250000000, updated: 1797250000000,
  }] },
};
const mixedCloud = mixedScopeFixture.records.workspaces.find(
  row => row.userId === fixture.authenticatedContext.subject
).state;
Object.assign(mixedCloud, {
  accounts: { linked: { email: "other-person@example.invalid" } },
  audit: [{ at: 1, by: "External Reviewer", text: "reviewed another user's record" }],
  bookings: [{ person: "Tutor Example", date: "2026-12-14", note: "private appointment note" }],
  chat: [{ role: "user", text: "legacy duplicate" }],
  chats: { "dm:Other Person": [{ from: "Other Person", text: "private message" }] },
  connections: { "Other Person": { status: "connected", at: 1 } },
  guestSaved: [{ id: "guest-save-from-an-earlier-session" }],
  notifications: [{ from: "Other Person", message: "private alert" }],
  queue: [{ contributor: "Other Person", email: "other-person@example.invalid", rows: [{ email: "other-person@example.invalid" }] }],
  referral: { code: "OWN-CODE", ledger: [{ email: "referred-person@example.invalid" }], pending: ["referred-person@example.invalid"] },
  space: { autoTr: true, groups: { "group-1": { members: ["Other Person"] } } },
  user: {
    email: "owner@example.invalid", userId: "synthetic-user-a", isAdmin: true,
    name: "Synthetic learner", displayName: "Synthetic learner", role: "student",
    avatar: 0, avatarData: "data:image/png;base64,QUJD",
    accountType: "learner_minimum_age", ageBand: "minimum_age_attested",
    supervisedLearner: false, createdAt: 1797250000000,
    plan: "pro", billing: "yearly", _ntMig: true,
    notes: { folders: [], notes: [{
      id: "note-locked-cloud", folder: "", title: "Cloud note", html: "<p>Keep this learner note.</p>",
      tags: [], pinned: false, locked: { salt: "NOTE_LOCK_SALT_SENTINEL", hash: "NOTE_LOCK_HASH_SENTINEL" },
      created: 1797250000000, updated: 1797250000000,
    }] },
  },
  askThreads: [{ id: "thread-owned", messages: [{ role: "user", text: "my learning question" }] }],
});
const mixedScopeArchive = await buildAccountExportArchive(makeInput({ sourceFixture: mixedScopeFixture }));
assert.equal(mixedScopeArchive.manifest.status, "incomplete");
const mixedCloudOut = mixedScopeArchive.payload.workspace.cloud.state;
for (const key of ["accounts", "audit", "bookings", "chat", "chats", "connections", "notifications", "queue"]) {
  assert.equal(mixedCloudOut[key], undefined, "Mixed-scope section must be omitted: " + key);
}
assert.equal(mixedCloudOut.space.groups, undefined);
assert.equal(mixedCloudOut.space.autoTr, true, "Non-personal space preference should be retained.");
assert.equal(mixedCloudOut.referral.ledger, undefined);
assert.equal(mixedCloudOut.referral.pending, undefined);
assert.equal(mixedCloudOut.referral.code, "OWN-CODE", "The account owner's referral code may be retained.");
assert.equal(mixedCloudOut.user.email, undefined);
assert.equal(mixedCloudOut.user.userId, undefined);
assert.equal(mixedCloudOut.user.isAdmin, undefined);
assert.equal(mixedCloudOut.user.displayName, "Synthetic learner");
assert.equal(mixedCloudOut.user.name, "Synthetic learner");
assert.equal(mixedCloudOut.user.role, "student");
assert.equal(mixedCloudOut.user.avatar, 0);
assert.equal(mixedCloudOut.user.avatarData, "data:image/png;base64,QUJD");
assert.equal(mixedCloudOut.user.accountType, "learner_minimum_age");
assert.equal(mixedCloudOut.user.ageBand, "minimum_age_attested");
assert.equal(mixedCloudOut.user.supervisedLearner, false);
assert.equal(mixedCloudOut.user.plan, undefined);
assert.equal(mixedCloudOut.user.billing, undefined);
assert.equal(mixedCloudOut.user._ntMig, undefined);
assert.ok(mixedScopeArchive.payload.workspace.schemaValidation.sources.cloud.validatedPaths.includes("user.profile"));
assert.equal(mixedCloudOut.guestSaved, undefined,
  "Device-wide guest saved IDs must not be attributed to the authenticated account.");
assert.equal(mixedScopeArchive.payload.devicePreferences.guestSaved, undefined,
  "The separate device-preferences payload must not leak the shared guest saved list.");
assert.equal(mixedCloudOut.user.notes.notes[0].title, "Cloud note");
assert.equal(mixedCloudOut.user.notes.notes[0].html, "<p>Keep this learner note.</p>");
assert.equal(mixedCloudOut.user.notes.notes[0].locked, undefined,
  "Cloud note password-derived lock metadata must be excluded while note content remains.");
assert.ok(mixedScopeArchive.payload.workspace.schemaValidation.sources.cloud.validatedPaths.includes("user.notes.structure"));
assert.ok(mixedScopeArchive.payload.workspace.schemaValidation.sources.cloud.validatedPaths.includes("user.notes.content"),
  "Canonical editor HTML is structurally validated while preserving the original note body.");
const mixedDeviceOut = mixedScopeArchive.payload.workspace.device.parentLocalState;
assert.equal(mixedDeviceOut.guestSaved, undefined);
assert.equal(mixedDeviceOut.user.notes.notes[0].title, "Device note");
assert.equal(mixedDeviceOut.user.notes.notes[0].html, "<p>Keep this device note.</p>");
assert.equal(mixedDeviceOut.user.notes.notes[0].locked, undefined,
  "Parent-local note password-derived lock metadata must be excluded while note content remains.");
assert.ok(mixedScopeArchive.payload.workspace.schemaValidation.sources.device.validatedPaths.includes("user.notes.structure"));
assert.ok(mixedScopeArchive.payload.workspace.schemaValidation.sources.device.validatedPaths.includes("user.notes.content"));
const mixedOutputText = JSON.stringify(mixedScopeArchive.payload);
for (const sentinel of [
  "NOTE_LOCK_SALT_SENTINEL", "NOTE_LOCK_HASH_SENTINEL",
  "DEVICE_NOTE_LOCK_SALT_SENTINEL", "DEVICE_NOTE_LOCK_HASH_SENTINEL",
]) {
  assert.equal(mixedOutputText.includes(sentinel), false, "Note lock verifier material leaked: " + sentinel);
}
assert.ok(mixedScopeArchive.payload.workspace.excludedSensitivePaths.includes("user.notes[].locked"));
assert.equal(mixedCloudOut.askThreads[0].messages[0].text, "my learning question");
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("queue"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("guestSaved"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("audit"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("space.groups"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("referral.ledger"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("user.email"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("user.plan"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("user.billing"));
assert.ok(mixedScopeArchive.payload.workspace.excludedMixedScopeSections.includes("user._ntMig"));

const tampered = structuredClone(archive);
tampered.payload.profile.displayName = "Changed after manifest";
assert.equal(await verifyAccountExportArchive(tampered), false, "Payload changes must invalidate checksums.");

await assert.rejects(
  buildAccountExportArchive({
    ...makeInput(),
    clientWorkspaceStringLengthLimit: 2000000,
  }),
  /Unsupported export option/,
  "Callers must not be able to raise the workspace-size ceiling."
);

const unsupportedSourceInput = makeInput();
unsupportedSourceInput.sourceResults.unreviewed_customer_table = { state: "loaded", records: [] };
await assert.rejects(
  buildAccountExportArchive(unsupportedSourceInput),
  /Unsupported account-export source/,
  "Unregistered source adapters must not be silently ignored."
);

const missingDevice = await buildAccountExportArchive(makeInput({ deviceSnapshot: null }));
assert.equal(missingDevice.manifest.status, "incomplete", "Missing parent-managed device state must produce an incomplete receipt.");
assert.equal(missingDevice.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");

const oversizedFixture = structuredClone(fixture);
oversizedFixture.records.workspaces.find(row => row.userId === fixture.authenticatedContext.subject).state.largeSyntheticField =
  "x".repeat(matrix.workspacePersistence.clientWorkspaceStringLengthLimit + 1);
const oversized = await buildAccountExportArchive(makeInput({ sourceFixture: oversizedFixture }));
assert.equal(oversized.manifest.status, "incomplete", "Oversized cloud workspace must not receive a complete receipt.");
assert.equal(oversized.manifest.perSourceStatus.find(item => item.sourceId === "cloud_workspace").status, "failed");

const wrongDeviceSnapshot = {
  ...fixture.deviceSnapshots.availableParentManaged,
  ownerSubject: "synthetic-user-b",
};
const wrongDevice = await buildAccountExportArchive(makeInput({ deviceSnapshot: wrongDeviceSnapshot }));
assert.equal(wrongDevice.manifest.status, "incomplete", "A wrong-owner device snapshot must not satisfy reconciliation.");
assert.equal(wrongDevice.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");

const unavailableSourceInput = makeInput();
unavailableSourceInput.sourceResults.entitlements = { state: "unavailable" };
const unavailableSource = await buildAccountExportArchive(unavailableSourceInput);
assert.equal(unavailableSource.manifest.status, "incomplete", "An unavailable required source must make the receipt incomplete.");
assert.equal(unavailableSource.manifest.perSourceStatus.find(item => item.sourceId === "entitlements").status, "unverified");

const failedContributionInput = makeInput();
failedContributionInput.sourceResults.resource_contribution_submission = {
  state: "loaded",
  submissions: fixture.records.contributionSubmissions,
  items: [],
};
const failedContribution = await buildAccountExportArchive(failedContributionInput);
assert.equal(failedContribution.manifest.status, "incomplete", "Partial contribution-source reads must not be marked complete.");
assert.equal(failedContribution.manifest.perSourceStatus.find(item => item.sourceId === "resource_contribution_submission").status, "failed");

await assert.rejects(
  buildAccountExportArchive({
    ...makeInput(),
    authContext: { verified: false, subject: fixture.authenticatedContext.subject },
  }),
  /verified server-side Auth context/,
  "Unverified identity context must be rejected."
);
await assert.rejects(
  buildAccountExportArchive({
    ...makeInput(),
    request: {
      exportRequestId: fixture.request.exportRequestId,
      generatedAt: fixture.request.generatedAt,
      requestedAccountSubject: "synthetic-user-b",
    },
  }),
  /Account identity is never request-supplied/,
  "A user-supplied account selector must be rejected."
);

console.log("Account export core passed synthetic contract: verified identity, exact 22-source coverage, owner scoping, secret and reviewer redaction, device reconciliation, unavailable/partial-source handling, oversized-workspace failure and SHA-256 tamper detection.");
