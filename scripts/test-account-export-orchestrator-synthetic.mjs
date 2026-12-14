import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_EXPORT_MAX_PAGES_PER_COLLECTION,
  ACCOUNT_EXPORT_PAGE_SIZE,
  buildAccountExportFromGateways,
} from "../supabase/functions/_shared/account-export-orchestrator.mjs";
import { verifyAccountExportArchive } from "../supabase/functions/_shared/account-export-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(fs.readFileSync(path.join(root, "governance/account-export-synthetic-fixtures-v1.json"), "utf8"));
assert.equal(fixture.syntheticOnly, true);
assert.equal(ACCOUNT_EXPORT_PAGE_SIZE, 250);
assert.equal(ACCOUNT_EXPORT_MAX_PAGES_PER_COLLECTION, 1000);

const owner = fixture.authenticatedContext.subject;
const foreignOwner = "synthetic-user-b";
const request = {
  exportRequestId: fixture.request.exportRequestId,
  generatedAt: fixture.request.generatedAt,
};

function collectionRecords(sourceId, collection) {
  const records = fixture.records;
  const map = {
    "profile:records": records.profiles,
    "cloud_workspace:records": records.workspaces,
    "ask_usage:records": [
      ...records.askUsage,
      { userId: owner, day: "2026-12-11", count: 2 },
    ],
    "entitlements:records": records.entitlements,
    "paypal_subscription_metadata:records": records.subscriptions,
    "institutional_access_request:records": records.institutionalRequests,
    "provider_directory_submission:records": records.providerSubmissions,
    "resource_contribution_submission:submissions": records.contributionSubmissions,
    "resource_contribution_submission:items": records.contributionItems.map(row => {
      const physicalRow = { ...row };
      delete physicalRow.contributorId;
      return physicalRow;
    }),
    "resource_contribution_submission:audit": records.contributionAudit.map(row => {
      const physicalRow = { ...row };
      delete physicalRow.contributorId;
      return physicalRow;
    }),
  };
  return map[sourceId + ":" + collection] || [];
}

function makeGateways({
  mode = "normal",
  deviceMode = "normal",
  accountType = "parent_managed_learner",
  userAccountType = null,
  userAgeBand = null,
  subject = owner,
} = {}) {
  const calls = [];
  let authCalls = 0;

  const authGateway = {
    async getVerifiedUser() {
      authCalls += 1;
      if (mode === "auth-error") throw new Error("synthetic Auth failure");
      return {
        id: subject,
        email: "learner-a@example.invalid",
        identities: [{ provider: "email" }],
        app_metadata: { ...(accountType === null ? {} : { account_type: accountType }), providers: ["ignore-this-source"] },
        user_metadata: {
          id: foreignOwner,
          subject: foreignOwner,
          ...(userAccountType ? { account_type: userAccountType } : {}),
          ...(userAgeBand ? { age_band: userAgeBand } : {}),
        },
      };
    },
  };

  const sourceGateway = {
    async readPage(query) {
      calls.push({
        ...query,
        relatedSubmissionIds: query.relatedSubmissionIds ? [...query.relatedSubmissionIds] : undefined,
      });
      assert.equal(query.ownerSubject, subject, "Every owner filter must derive from verified Auth.");
      assert.equal(query.pageSize, ACCOUNT_EXPORT_PAGE_SIZE, "Page size is fixed by the orchestration contract.");

      if (mode === "fail-after-first-page" && query.sourceId === "ask_usage" && query.cursor === "1") {
        throw new Error("synthetic second-page outage");
      }
      if (mode === "contribution-audit-error"
        && query.sourceId === "resource_contribution_submission"
        && query.collection === "audit") {
        throw new Error("synthetic audit read failure");
      }
      if (mode === "foreign-row" && query.sourceId === "profile") {
        return { records: [fixture.records.profiles.find(row => row.userId === foreignOwner)], nextCursor: null };
      }
      if (mode === "empty-page-with-cursor" && query.sourceId === "ask_usage") {
        return { records: [], nextCursor: "unexpected" };
      }

      let rows = collectionRecords(query.sourceId, query.collection);
      if (query.ownerField) {
        rows = rows.filter(row => row[query.ownerField] === query.ownerSubject);
      } else if (!query.relatedSubmissionIds) {
        throw new Error("missing_parent_submission_scope");
      } else {
        assert.ok(rows.every(row => !Object.hasOwn(row, "contributorId")),
          "Physical contribution child rows must not fabricate a contributor_id column.");
      }
      if (query.relatedSubmissionIds) {
        rows = rows.filter(row => query.relatedSubmissionIds.includes(row.submissionId));
      }

      if (mode === "repeat-cursor" && query.sourceId === "ask_usage") {
        const selected = rows[query.cursor === null ? 0 : 1];
        return {
          records: selected ? [selected] : [],
          nextCursor: "repeat",
        };
      }

      const start = query.cursor === null ? 0 : Number(query.cursor);
      const pageRecords = rows.slice(start, start + 1);
      const end = start + pageRecords.length;
      return {
        records: pageRecords,
        nextCursor: end < rows.length ? String(end) : null,
      };
    },
  };

  const parentManagedByMetadata = accountType === "parent_managed_learner"
    || ["parent_managed_child", "parent_managed_learner", "parent_managed"].includes(userAccountType)
    || userAgeBand === "parent_managed";
  let deviceGateway;
  if (deviceMode !== "missing") {
    deviceGateway = {
      async readCurrentDeviceState() {
        if (deviceMode === "error") throw new Error("synthetic device read error");
        if (deviceMode === "wrong-owner") {
          return {
            ...fixture.deviceSnapshots.availableParentManaged,
            ownerSubject: foreignOwner,
          };
        }
        if (!parentManagedByMetadata) {
          return {
            ownerSubject: subject,
            kind: "standard",
            ordinaryPreferences: { theme: "dark", textSize: "M" },
            currentWorkspaceState: {
              notes: [{ id: "standard-device-note", body: "current standard workspace" }],
            },
          };
        }
        return structuredClone(fixture.deviceSnapshots.availableParentManaged);
      },
    };
  }

  return {
    authGateway,
    sourceGateway,
    deviceGateway,
    calls,
    get authCalls() { return authCalls; },
  };
}

const requestGateways = makeGateways();
const result = await buildAccountExportFromGateways({
  authGateway: requestGateways.authGateway,
  sourceGateway: requestGateways.sourceGateway,
  deviceGateway: requestGateways.deviceGateway,
  request,
});

assert.equal(result.archive.manifest.status, "incomplete",
  "Complete database reads cannot override the unverified nested workspace schema.");
assert.equal(result.archive.manifest.accountScope.subjectRef, owner);
assert.equal(result.executionReceipt.identitySource, "server_verified_auth_gateway");
assert.equal(result.executionReceipt.completenessScope, "application_controlled_account_data");
assert.equal(result.executionReceipt.deviceSnapshotAttestation, "not_cryptographically_attested");
assert.equal(await verifyAccountExportArchive(result.archive), true);
assert.equal(result.archive.payload.authIdentity.subject, owner);
assert.equal(
  result.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status,
  "unverified",
  "A present parent-managed device snapshot remains unverified until its nested schema is validated."
);
assert.equal(
  result.archive.manifest.perSourceStatus.find(item => item.sourceId === "cloud_workspace").status,
  "unverified",
  "Cloud workspace JSON must not be treated as complete without a versioned nested allowlist."
);
assert.equal(result.archive.payload.askUsage.length, 2, "All pages must be collected before a source is complete.");
assert.equal(result.archive.payload.resourceContributions.submissions.length, 1);
assert.equal(result.archive.payload.resourceContributions.items.length, 1);
assert.equal(result.archive.payload.resourceContributions.audit.length, 1);
assert.equal(JSON.stringify(result.archive.payload).includes("Private note B"), false);
assert.equal(JSON.stringify(result.archive.payload).includes("Private biography B"), false);
assert.equal(JSON.stringify(result.archive.payload).includes("Private resource B"), false);
assert.equal(JSON.stringify(result.archive.payload).includes("Private contribution item B"), false);
assert.equal(JSON.stringify(result.archive.payload).includes("Third Party Reviewer"), false);

const askUsageReads = result.executionReceipt.sourceReads.filter(item => item.sourceId === "ask_usage");
assert.equal(askUsageReads.length, 1);
assert.equal(askUsageReads[0].status, "completed");
assert.equal(askUsageReads[0].pagesRead, 2);
assert.equal(askUsageReads[0].itemCount, 2);
assert.ok(requestGateways.calls.every(call => call.ownerSubject === owner));
assert.ok(requestGateways.calls.every(call => call.ownerField === "userId" || call.ownerField === "ownerId" || call.ownerField === "contributorId" || call.ownerField === null));
assert.ok(requestGateways.calls.every(call => call.cursor === null || typeof call.cursor === "string"));

const contributionItemQuery = requestGateways.calls.find(
  call => call.sourceId === "resource_contribution_submission" && call.collection === "items"
);
const contributionAuditQuery = requestGateways.calls.find(
  call => call.sourceId === "resource_contribution_submission" && call.collection === "audit"
);
assert.equal(contributionItemQuery.ownerField, null, "Contribution items have no direct contributor_id owner column.");
assert.equal(contributionAuditQuery.ownerField, null, "Contribution audit rows have no direct contributor_id owner column.");
assert.deepEqual(contributionItemQuery.relatedSubmissionIds, ["synthetic-contribution-a"]);
assert.deepEqual(contributionAuditQuery.relatedSubmissionIds, ["synthetic-contribution-a"]);
assert.ok(result.archive.payload.resourceContributions.items.every(row => row.contributorId === owner),
  "The normalized core owner field must be derived only after the parent-submission scope check.");
assert.ok(result.archive.payload.resourceContributions.audit.every(row => row.contributorId === owner),
  "Contribution audit owner fields must be normalized from verified Auth, not fetched from the physical table.");

const partialGateways = makeGateways({ mode: "fail-after-first-page" });
const partial = await buildAccountExportFromGateways({
  authGateway: partialGateways.authGateway,
  sourceGateway: partialGateways.sourceGateway,
  deviceGateway: partialGateways.deviceGateway,
  request,
});
assert.equal(partial.archive.manifest.status, "incomplete");
assert.equal(partial.archive.manifest.perSourceStatus.find(item => item.sourceId === "ask_usage").status, "failed");
assert.deepEqual(partial.archive.payload.askUsage, [], "Partial pages must be discarded rather than exported as complete.");
const partialReceipt = partial.executionReceipt.sourceReads.find(item => item.sourceId === "ask_usage");
assert.equal(partialReceipt.status, "failed");
assert.equal(partialReceipt.pagesRead, 1);
assert.equal(partialReceipt.itemCount, 0);
assert.equal(partialReceipt.partialDataDiscarded, true);
assert.equal(partialReceipt.errorCode, "adapter_error");

const foreignGateways = makeGateways({ mode: "foreign-row" });
const foreign = await buildAccountExportFromGateways({
  authGateway: foreignGateways.authGateway,
  sourceGateway: foreignGateways.sourceGateway,
  deviceGateway: foreignGateways.deviceGateway,
  request,
});
assert.equal(foreign.archive.manifest.status, "incomplete");
assert.equal(foreign.archive.manifest.perSourceStatus.find(item => item.sourceId === "profile").status, "failed");
assert.deepEqual(foreign.archive.payload.profile, [], "A cross-owner response must fail closed.");

const cursorGateways = makeGateways({ mode: "repeat-cursor" });
const cursorFailure = await buildAccountExportFromGateways({
  authGateway: cursorGateways.authGateway,
  sourceGateway: cursorGateways.sourceGateway,
  deviceGateway: cursorGateways.deviceGateway,
  request,
});
assert.equal(cursorFailure.archive.manifest.perSourceStatus.find(item => item.sourceId === "ask_usage").status, "failed");
assert.equal(cursorFailure.executionReceipt.sourceReads.find(item => item.sourceId === "ask_usage").errorCode, "repeated_cursor");

const emptyPageGateways = makeGateways({ mode: "empty-page-with-cursor" });
const emptyPage = await buildAccountExportFromGateways({
  authGateway: emptyPageGateways.authGateway,
  sourceGateway: emptyPageGateways.sourceGateway,
  deviceGateway: emptyPageGateways.deviceGateway,
  request,
});
assert.equal(emptyPage.archive.manifest.perSourceStatus.find(item => item.sourceId === "ask_usage").status, "failed");
assert.equal(emptyPage.executionReceipt.sourceReads.find(item => item.sourceId === "ask_usage").errorCode, "empty_page_with_cursor");

const contributionFailureGateways = makeGateways({ mode: "contribution-audit-error" });
const contributionFailure = await buildAccountExportFromGateways({
  authGateway: contributionFailureGateways.authGateway,
  sourceGateway: contributionFailureGateways.sourceGateway,
  deviceGateway: contributionFailureGateways.deviceGateway,
  request,
});
assert.equal(
  contributionFailure.archive.manifest.perSourceStatus.find(item => item.sourceId === "resource_contribution_submission").status,
  "failed"
);
assert.deepEqual(
  contributionFailure.archive.payload.resourceContributions,
  { submissions: [], items: [], audit: [] },
  "A partial multi-table contribution read must not leak into the archive."
);

const deviceMissingGateways = makeGateways({ deviceMode: "missing" });
const deviceMissing = await buildAccountExportFromGateways({
  authGateway: deviceMissingGateways.authGateway,
  sourceGateway: deviceMissingGateways.sourceGateway,
  request,
});
assert.equal(deviceMissing.archive.manifest.status, "incomplete");
assert.equal(deviceMissing.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");

const wrongDeviceGateways = makeGateways({ deviceMode: "wrong-owner" });
const wrongDevice = await buildAccountExportFromGateways({
  authGateway: wrongDeviceGateways.authGateway,
  sourceGateway: wrongDeviceGateways.sourceGateway,
  deviceGateway: wrongDeviceGateways.deviceGateway,
  request,
});
assert.equal(wrongDevice.archive.manifest.status, "incomplete");
assert.equal(wrongDevice.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");

const standardGateways = makeGateways({ accountType: "standard" });
const standard = await buildAccountExportFromGateways({
  authGateway: standardGateways.authGateway,
  sourceGateway: standardGateways.sourceGateway,
  deviceGateway: standardGateways.deviceGateway,
  request,
});
assert.equal(standard.archive.manifest.status, "incomplete",
  "A complete standard-account read cannot bypass the nested workspace schema gate.");
assert.equal(
  standard.archive.payload.workspace.device.currentWorkspaceState.notes[0].body,
  "current standard workspace"
);
assert.equal(
  standard.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status,
  "not_applicable"
);
assert.equal(
  standard.archive.manifest.perSourceStatus.find(item => item.sourceId === "ordinary_device_preferences").status,
  "unverified",
  "A present current-device workspace still needs versioned nested-field validation."
);
assert.equal(
  standard.executionReceipt.sourceReads.find(item => item.sourceId === "parent_managed_device_state").status,
  "not_applicable"
);

const standardDeviceMissingGateways = makeGateways({
  accountType: "standard",
  deviceMode: "missing",
});
const standardDeviceMissing = await buildAccountExportFromGateways({
  authGateway: standardDeviceMissingGateways.authGateway,
  sourceGateway: standardDeviceMissingGateways.sourceGateway,
  request,
});
assert.equal(standardDeviceMissing.archive.manifest.status, "incomplete");
assert.equal(
  standardDeviceMissing.archive.manifest.perSourceStatus.find(item => item.sourceId === "ordinary_device_preferences").status,
  "unverified",
  "A standard account without its current-device workspace snapshot must remain incomplete."
);

const authFailureGateways = makeGateways({ mode: "auth-error" });
await assert.rejects(
  buildAccountExportFromGateways({
    authGateway: authFailureGateways.authGateway,
    sourceGateway: authFailureGateways.sourceGateway,
    deviceGateway: authFailureGateways.deviceGateway,
    request,
  }),
  /Server-side Auth verification failed/
);
assert.equal(authFailureGateways.calls.length, 0, "No source query may run before verified Auth succeeds.");

const unverifiedUserGateways = makeGateways({ subject: "" });
await assert.rejects(
  buildAccountExportFromGateways({
    authGateway: unverifiedUserGateways.authGateway,
    sourceGateway: unverifiedUserGateways.sourceGateway,
    deviceGateway: unverifiedUserGateways.deviceGateway,
    request,
  }),
  /did not return a verified user/
);
assert.equal(unverifiedUserGateways.calls.length, 0);

// Unknown/non-parent account metadata does not block export of the verified
// owner's own data. It is classified as a standard account for device-source
// completeness, not granted access to any additional owner scope.
const unknownAccountTypeGateways = makeGateways({ accountType: "future_role_v2" });
const unknownAccountType = await buildAccountExportFromGateways({
  authGateway: unknownAccountTypeGateways.authGateway,
  sourceGateway: unknownAccountTypeGateways.sourceGateway,
  deviceGateway: unknownAccountTypeGateways.deviceGateway,
  request,
});
assert.equal(unknownAccountType.archive.manifest.status, "incomplete",
  "Unknown non-parent roles remain owner-scoped but cannot bypass workspace schema verification.");
assert.equal(unknownAccountType.archive.manifest.accountScope.subjectRef, owner);
assert.equal(
  unknownAccountType.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status,
  "not_applicable"
);

// The live SPA's parent_managed_child user_metadata signal selects the
// parent-local source even where app_metadata.account_type is not populated.
const parentUserMetadataGateways = makeGateways({
  accountType: null,
  userAccountType: "parent_managed_child",
  userAgeBand: "parent_managed",
  deviceMode: "missing",
});
const parentUserMetadata = await buildAccountExportFromGateways({
  authGateway: parentUserMetadataGateways.authGateway,
  sourceGateway: parentUserMetadataGateways.sourceGateway,
  request,
});
assert.equal(parentUserMetadata.archive.manifest.status, "incomplete");
assert.equal(
  parentUserMetadata.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status,
  "pending"
);

const maliciousRequestGateways = makeGateways();
await assert.rejects(
  buildAccountExportFromGateways({
    authGateway: maliciousRequestGateways.authGateway,
    sourceGateway: maliciousRequestGateways.sourceGateway,
    request: { ...request, requestedAccountSubject: foreignOwner },
  }),
  /Account identity is never request-supplied/
);
assert.equal(maliciousRequestGateways.authCalls, 0, "Invalid request metadata must be rejected before Auth or source access.");

await assert.rejects(
  buildAccountExportFromGateways({
    authGateway: requestGateways.authGateway,
    sourceGateway: requestGateways.sourceGateway,
    deviceGateway: requestGateways.deviceGateway,
    request,
    subject: foreignOwner,
  }),
  /Unsupported orchestration input/
);

console.log("Account export orchestration passed synthetic contracts: verified Auth identity authority, exact owner filters, paginated reads, contribution submission linkage, cross-owner rejection, cursor/empty-page rejection, partial-read discard receipts, device-state gating and pre-query Auth/request validation.");
