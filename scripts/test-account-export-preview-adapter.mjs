import assert from "node:assert/strict";
import {
  createAccountExportPreviewHandler,
} from "../supabase/functions/_shared/account-export-preview-handler.mjs";

const owner = "synthetic-owner-a";
const foreign = "synthetic-owner-b";
const calls = [];
let authClientCreations = 0;
let adminClientCreations = 0;
let authCalls = 0;

const tables = {
  profiles: [
    { id: owner, display_name: "Synthetic Learner A", created_at: "2026-12-14T00:00:00Z", password_hash: "DO_NOT_EXPORT" },
    { id: foreign, display_name: "Foreign Learner", created_at: "2026-12-14T00:00:00Z" },
  ],
  ask_usage_daily: [
    { user_id: owner, usage_date: "2026-12-12", prompts_used: 3, updated_at: "2026-12-12T23:00:00Z" },
    { user_id: owner, usage_date: "2026-12-13", prompts_used: 7, updated_at: "2026-12-13T23:00:00Z" },
    { user_id: foreign, usage_date: "2026-12-13", prompts_used: 99, updated_at: "2026-12-13T23:00:00Z" },
  ],
  user_workspaces: [
    { user_id: owner, state: { preferences: { theme: "dark" }, notes: [{ id: "note-a", body: "Synthetic note A" }] }, created_at: "2026-12-14T00:00:00Z", updated_at: "2026-12-14T00:00:00Z" },
    { user_id: foreign, state: { notes: [{ id: "private-note", body: "FOREIGN_PRIVATE_NOTE" }] }, created_at: "2026-12-14T00:00:00Z", updated_at: "2026-12-14T00:00:00Z" },
  ],
  user_entitlements: [
    { user_id: owner, plan_key: "free", billing_cycle: "monthly", status: "active", starts_at: "2026-12-01T00:00:00Z", expires_at: null, source: "synthetic", note: "ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL", created_by: "synthetic-admin" },
    { user_id: foreign, plan_key: "pro", billing_cycle: "yearly", status: "active", starts_at: "2026-11-01T00:00:00Z", expires_at: null, source: "synthetic", note: "foreign entitlement" },
  ],
  paypal_subscriptions: [
    { id: "subscription-a", user_id: owner, paypal_subscription_id: "provider-sub-a", paypal_plan_id: "plan-a", plan_key: "monthly", status: "ACTIVE", payer_email: "learner-a@example.invalid", next_billing_time: null, last_payment_at: null, payment_status: null, cancel_requested_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    { id: "subscription-b", user_id: foreign, paypal_subscription_id: "provider-sub-b", paypal_plan_id: "plan-b", plan_key: "yearly", status: "ACTIVE", payer_email: "learner-b@example.invalid", next_billing_time: null, last_payment_at: null, payment_status: null, cancel_requested_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  institutional_access_requests: [
    { id: "request-a", user_id: owner, organization_name: "Own School", contact_email: "own@example.invalid", contact_role: "learner", estimated_seats: 10, message: "Synthetic request", consent_to_contact: true, status: "pending", created_at: "2026-12-01T00:00:00Z" },
    { id: "request-b", user_id: foreign, organization_name: "Foreign School", contact_email: "foreign@example.invalid", contact_role: "admin", estimated_seats: 99, message: "FOREIGN_PRIVATE_REQUEST", consent_to_contact: true, status: "pending", created_at: "2026-12-01T00:00:00Z" },
  ],
  provider_directory_submissions: [
    { id: "provider-a", owner_id: owner, display_name: "Own Provider", provider_type: "educator", website: "https://example.invalid/own", biography: "Own biography", languages: ["English"], subjects: ["Math"], learning_stages: ["primary"], status: "pending", note: "own", reviewed_by: "synthetic-reviewer", reviewed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    { id: "provider-b", owner_id: foreign, display_name: "Foreign Provider", provider_type: "educator", website: "https://example.invalid/foreign", biography: "FOREIGN_PRIVATE_BIO", languages: ["French"], subjects: ["Science"], learning_stages: ["secondary"], status: "approved", note: "foreign", reviewed_by: "synthetic-reviewer", reviewed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  resource_contribution_submissions: [
    { id: "submission-a", contributor_id: owner, name: "Own resources", status: "pending", records: [{ title: "Own resource", url: "https://example.invalid/a" }], record_count: 1, note: "own", reviewed_by: "synthetic-reviewer", reviewed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    { id: "submission-b", contributor_id: foreign, name: "Foreign resources", status: "pending", records: [{ title: "FOREIGN_PRIVATE_RESOURCE", url: "https://example.invalid/b" }], record_count: 1, note: "foreign", reviewed_by: "synthetic-reviewer", reviewed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  resource_contribution_items: [
    { submission_id: "submission-a", resource_id: "resource-a", category_id: "category-a", created_resource: true, created_category_link: true, created_at: "2026-12-01T00:00:00Z" },
    { submission_id: "submission-b", resource_id: "resource-b", category_id: "category-b", created_resource: true, created_category_link: true, created_at: "2026-12-01T00:00:00Z" },
  ],
  resource_contribution_audit: [
    { id: "audit-a", submission_id: "submission-a", actor_id: "synthetic-reviewer", action: "submitted", note: "REVIEWER_PRIVATE_NOTE", affected_count: 1, created_at: "2026-12-01T00:00:00Z" },
    { id: "audit-b", submission_id: "submission-b", actor_id: "synthetic-reviewer", action: "approved", note: "FOREIGN_REVIEWER_NOTE", affected_count: 1, created_at: "2026-12-01T00:00:00Z" },
  ],
};

function createFakeAdminClient() {
  return {
    from(table) {
      calls.push({ type: "from", table });
      const state = { filters: [], orders: [], range: [0, 249], columns: "" };
      const builder = {
        select(columns) { state.columns = columns; return this; },
        eq(column, value) { state.filters.push({ type: "eq", column, value }); return this; },
        in(column, values) { state.filters.push({ type: "in", column, values: [...values] }); return this; },
        order(column, options) { state.orders.push({ column, ascending: options?.ascending }); return this; },
        range(start, end) { state.range = [start, end]; return this; },
        then(resolve, reject) {
          let rows = [...(tables[table] || [])];
          for (const filter of state.filters) {
            if (filter.type === "eq") rows = rows.filter(row => row[filter.column] === filter.value);
            if (filter.type === "in") rows = rows.filter(row => filter.values.includes(row[filter.column]));
          }
          for (const order of [...state.orders].reverse()) {
            rows.sort((a, b) => {
              const av = String(a[order.column] ?? "");
              const bv = String(b[order.column] ?? "");
              return av.localeCompare(bv) * (order.ascending ? 1 : -1);
            });
          }
          const [start, end] = state.range;
          calls.push({ type: "query", table, columns: state.columns, filters: state.filters, orders: state.orders, range: state.range });
          return Promise.resolve({ data: rows.slice(start, end + 1), error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
    rpc(name, args) {
      calls.push({ type: "rpc", name, args });
      if (name !== "account_export_snapshot_v1") {
        return Promise.resolve({ data: null, error: { message: "unexpected_rpc" } });
      }
      const ownerRows = (table, field) => (tables[table] || [])
        .filter(row => row[field] === args.p_user_id);
      const submissions = ownerRows("resource_contribution_submissions", "contributor_id");
      const submissionIds = new Set(submissions.map(row => row.id));
      return Promise.resolve({
        data: {
          snapshot: {
            owner_subject: args.p_user_id,
            captured_at: "2026-12-14T12:00:00.000Z",
            consistency: "postgres_stable_function_statement_snapshot",
          },
          sources: {
            profile: { records: ownerRows("profiles", "id") },
            cloud_workspace: { records: ownerRows("user_workspaces", "user_id") },
            ask_usage: {
              records: ownerRows("ask_usage_daily", "user_id")
                .sort((a, b) => a.usage_date.localeCompare(b.usage_date)),
            },
            entitlements: { records: ownerRows("user_entitlements", "user_id") },
            paypal_subscription_metadata: { records: ownerRows("paypal_subscriptions", "user_id") },
            institutional_access_request: { records: ownerRows("institutional_access_requests", "user_id") },
            provider_directory_submission: { records: ownerRows("provider_directory_submissions", "owner_id") },
            resource_contribution_submission: {
              submissions,
              items: (tables.resource_contribution_items || [])
                .filter(row => submissionIds.has(row.submission_id)),
              audit: (tables.resource_contribution_audit || [])
                .filter(row => submissionIds.has(row.submission_id)),
            },
          },
        },
        error: null,
      });
    },
  };
}

function makeHandler({
  enabled = "true",
  url = "https://ndbqwonnbxhrcgzhnulb.supabase.co",
  tokenValid = true,
  accountType = "standard",
  userAccountType = "adult_parent_guardian_educator",
  userAgeBand = "minimum_age_attested",
} = {}) {
  const values = {
    ACCOUNT_EXPORT_PREVIEW_ENABLED: enabled,
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: "synthetic-public-key",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
  };
  return createAccountExportPreviewHandler({
    env: name => values[name],
    randomUUID: () => "synthetic-export-request",
    now: () => new Date("2026-12-14T12:00:00.000Z"),
    createAuthClient: () => {
      authClientCreations += 1;
      return {
        auth: {
          async getUser(token) {
            authCalls += 1;
            assert.equal(token, "valid-access-token");
            return tokenValid
              ? {
                data: { user: {
                  id: owner,
                  email: "learner-a@example.invalid",
                  identities: [{ provider: "email" }],
                  app_metadata: accountType === null ? {} : { account_type: accountType },
                  user_metadata: {
                    id: foreign,
                    ...(userAccountType ? { account_type: userAccountType } : {}),
                    ...(userAgeBand ? { age_band: userAgeBand } : {}),
                  },
                } },
                error: null,
              }
              : { data: { user: null }, error: { message: "invalid token" } };
          },
        },
      };
    },
    createAdminClient: () => {
      adminClientCreations += 1;
      return createFakeAdminClient();
    },
  });
}

function request({ body = "{}", token = "valid-access-token", url = "https://r42-staging-app.hostingersite.com" } = {}) {
  return new Request("https://preview.invalid", {
    method: "POST",
    headers: {
      Origin: url,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    body,
  });
}

const disabled = await makeHandler({ enabled: "false" })(request());
assert.equal(disabled.status, 404);
assert.equal(authClientCreations, 0);
assert.equal(adminClientCreations, 0);

const productionBlocked = await makeHandler({ url: "https://fxxjainrhtdezyzbqynn.supabase.co" })(request());
assert.equal(productionBlocked.status, 404);
assert.equal(authClientCreations, 0);
assert.equal(adminClientCreations, 0);

const authCreationsBeforeInvalidBody = authClientCreations;
const invalidBody = await makeHandler()(request({ body: JSON.stringify({ userId: foreign }) }));
assert.equal(invalidBody.status, 400);
assert.equal(authClientCreations, authCreationsBeforeInvalidBody + 1,
  "A syntactically valid bearer token must be verified before JSON/device validation.");
const forgedDeviceIdentity = await makeHandler()(request({
  body: JSON.stringify({
    deviceSnapshot: {
      workspaceState: { notes: [] },
      preferences: { theme: "dark" },
      ownerSubject: foreign,
    },
  }),
}));
assert.equal(forgedDeviceIdentity.status, 400);
const unsupportedDevicePreference = await makeHandler()(request({
  body: JSON.stringify({
    deviceSnapshot: {
      workspaceState: { notes: [] },
      preferences: { theme: "dark", accountId: foreign },
    },
  }),
}));
assert.equal(unsupportedDevicePreference.status, 400);
const oversizedDeviceSnapshot = await makeHandler()(request({
  body: JSON.stringify({
    deviceSnapshot: {
      workspaceState: { notes: [{ body: "x".repeat(430001) }] },
      preferences: { theme: "dark" },
    },
  }),
}));
assert.equal(oversizedDeviceSnapshot.status, 400);

// Size limits are byte limits, not JavaScript UTF-16 character counts.
// These valid JSON bodies fit the prior character limits but exceed the intended UTF-8 limits.
const oversizedUtf8DeviceSnapshot = await makeHandler()(request({
  body: JSON.stringify({
    deviceSnapshot: {
      workspaceState: { note: "😀".repeat(108000) },
      preferences: { theme: "dark" },
    },
  }),
}));
assert.equal(oversizedUtf8DeviceSnapshot.status, 400);
assert.equal((await oversizedUtf8DeviceSnapshot.json()).code, "device_snapshot_too_large");

const oversizedUtf8RequestBody = await makeHandler()(request({
  body: JSON.stringify({ unsupported: "😀".repeat(120000) }),
}));
assert.equal(oversizedUtf8RequestBody.status, 413,
  "The complete UTF-8 request body must be bounded even when its UTF-16 length is smaller.");

let oversizedStreamCancelled = false;
const oversizedStreamChunk = new TextEncoder().encode("😀".repeat(80000));
const oversizedStream = new ReadableStream({
  pull(controller) {
    controller.enqueue(oversizedStreamChunk);
  },
  cancel() {
    oversizedStreamCancelled = true;
  },
});
const authCreationsBeforeOversizedStream = authClientCreations;
const oversizedStreamResponse = await makeHandler()({
  method: "POST",
  headers: new Headers({
    Origin: "https://r42-staging-app.hostingersite.com",
    Authorization: "Bearer valid-access-token",
    "Content-Type": "application/json",
  }),
  body: oversizedStream,
});
assert.equal(oversizedStreamResponse.status, 413);
assert.equal(oversizedStreamCancelled, true,
  "An oversized request stream must be cancelled as soon as its byte budget is exceeded.");
assert.equal(authClientCreations, authCreationsBeforeOversizedStream,
  "Oversized request streams must be rejected before creating an Auth client.");

const authCreationsBeforeMissingToken = authClientCreations;
const missingToken = await makeHandler()(request({ token: "" }));
assert.equal(missingToken.status, 401);
assert.equal(authClientCreations, authCreationsBeforeMissingToken,
  "A missing bearer token must be rejected before creating an Auth client.");

const invalidToken = await makeHandler({ tokenValid: false })(request());
assert.equal(invalidToken.status, 401);
assert.equal(adminClientCreations, 0);

const resultResponse = await makeHandler()(request());
assert.equal(resultResponse.status, 200);
const result = await resultResponse.json();
assert.equal(result.preview, true);
assert.equal(result.deployable, false);
assert.equal(result.archive.manifest.accountScope.subjectRef, owner);
assert.equal(result.archive.manifest.status, "incomplete");
assert.equal(result.archive.payload.profile.displayName, "Synthetic Learner A");
assert.equal(result.archive.payload.workspace.cloud.state.notes[0].body, "Synthetic note A");
assert.equal(result.archive.payload.resourceContributions.submissions.length, 1);
assert.equal(result.archive.payload.resourceContributions.items.length, 1);
assert.equal(result.archive.payload.resourceContributions.audit.length, 1);

const askUsageStatus = result.archive.manifest.perSourceStatus.find(item => item.sourceId === "ask_usage");
assert.equal(askUsageStatus.status, "completed");
assert.equal(result.archive.payload.askUsage.length, 2);
assert.deepEqual(result.archive.payload.askUsage.map(row => row.count), [3, 7]);
assert.deepEqual(result.archive.payload.askUsage.map(row => row.id), [
  owner + ":2026-12-12", owner + ":2026-12-13",
]);
assert.equal(result.archive.payload.askUsage.some(row => row.userId === foreign), false);
const snapshotCallsAfterFirstExport = calls.filter(call => call.type === "rpc" && call.name === "account_export_snapshot_v1");
assert.equal(snapshotCallsAfterFirstExport.length, 1, "Every source and page must reuse one database snapshot RPC.");
assert.deepEqual(snapshotCallsAfterFirstExport[0].args, { p_user_id: owner });
assert.equal(calls.some(call => call.type === "from"), false, "The preview must not issue separate PostgREST table reads.");
assert.equal(result.archive.manifest.status, "incomplete");
assert.equal(result.executionReceipt.snapshotConsistency, "postgres_stable_function_statement_snapshot");
assert.equal(result.executionReceipt.snapshotCapturedAt, "2026-12-14T12:00:00.000Z");
assert.equal(result.executionReceipt.deviceSnapshotHandoff, "not_supplied");
assert.ok(result.archive.manifest.disclosures.some(value => value.includes("Current-device state and unsaved in-memory changes were not supplied")));

const outputText = JSON.stringify(result.archive.payload);
for (const sentinel of ["FOREIGN_PRIVATE_NOTE", "FOREIGN_PRIVATE_BIO", "FOREIGN_PRIVATE_REQUEST", "FOREIGN_PRIVATE_RESOURCE", "REVIEWER_PRIVATE_NOTE", "ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL", "synthetic-reviewer", "synthetic-admin"]) {
  assert.equal(outputText.includes(sentinel), false, "Private or third-party data must not enter the archive: " + sentinel);
}

const parentManagedResponse = await makeHandler({ accountType: "parent_managed_learner" })(request());
assert.equal(parentManagedResponse.status, 200);
const parentManaged = await parentManagedResponse.json();
assert.equal(parentManaged.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "pending");
assert.equal(parentManaged.archive.manifest.status, "incomplete");

const standardDeviceResponse = await makeHandler()(request({
  body: JSON.stringify({
    deviceSnapshot: {
      workspaceState: {
        notes: [{ id: "device-note-standard", body: "Current in-memory note" }],
        user: { email: "remove@example.invalid", userId: foreign, isAdmin: true },
        accounts: { foreign: { token: "DO_NOT_EXPORT" } },
        provider: { name: "none", key: "DO_NOT_EXPORT" },
      },
      preferences: {
        lang: "en", theme: "dark", tsize: "M", sbMin: true,
        uiDefaultsVersion: 1, sound: false, notificationsEnabled: true,
        notificationSound: false, tsMig: true,
      },
      revision: "device-rev-standard",
    },
  }),
}));
assert.equal(standardDeviceResponse.status, 200);
const standardDevice = await standardDeviceResponse.json();
assert.equal(standardDevice.archive.manifest.status, "incomplete");
assert.equal(standardDevice.executionReceipt.deviceSnapshotHandoff, "client_supplied_under_verified_auth_session");
assert.equal(standardDevice.executionReceipt.deviceSnapshotAttestation, "not_cryptographically_attested");
assert.equal(standardDevice.archive.payload.workspace.device.currentWorkspaceState.notes[0].body, "Current in-memory note");
const standardDeviceText = JSON.stringify(standardDevice.archive.payload.workspace.device);
for (const forbidden of ["remove@example.invalid", foreign, "DO_NOT_EXPORT"]) {
  assert.equal(standardDeviceText.includes(forbidden), false, "Device snapshot must redact account identity and secrets: " + forbidden);
}

const parentDeviceResponse = await makeHandler({ accountType: "parent_managed_learner" })(request({
  body: JSON.stringify({
    deviceSnapshot: {
      workspaceState: {
        learnerNotes: [{ id: "parent-device-note", body: "Current supervised learner state" }],
        queue: [{ contributor: "Other Person", email: "other-person@example.invalid" }],
        chats: { "dm:Other Person": [{ from: "Other Person", text: "private message" }] },
        user: { email: "owner@example.invalid", userId: owner, isAdmin: true, displayName: "Learner" },
        space: { autoTr: true, groups: { "group-a": { members: ["Other Person"] } } },
      },
      preferences: { lang: "en", theme: "dark", tsize: "M", sbMin: true, uiDefaultsVersion: 1 },
      revision: "device-rev-parent",
    },
  }),
}));
assert.equal(parentDeviceResponse.status, 200);
const parentDevice = await parentDeviceResponse.json();
assert.equal(parentDevice.archive.manifest.status, "incomplete");
assert.equal(parentDevice.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status, "unverified");
const parentDeviceState = parentDevice.archive.payload.workspace.device.parentLocalState;
assert.equal(parentDeviceState.learnerNotes[0].body, "Current supervised learner state");
assert.equal(parentDeviceState.queue, undefined);
assert.equal(parentDeviceState.chats, undefined);
assert.equal(parentDeviceState.user.email, undefined);
assert.equal(parentDeviceState.user.userId, undefined);
assert.equal(parentDeviceState.user.isAdmin, undefined);
assert.equal(parentDeviceState.user.displayName, "Learner");
assert.equal(parentDeviceState.space.groups, undefined);
assert.equal(parentDeviceState.space.autoTr, true);
assert.ok(parentDevice.archive.payload.workspace.excludedMixedScopeSections.includes("queue"));
assert.ok(parentDevice.archive.payload.workspace.excludedMixedScopeSections.includes("chats"));
assert.ok(parentDevice.archive.payload.workspace.excludedMixedScopeSections.includes("space.groups"));

// Current SPA accounts use user_metadata.account_type values such as
// adult_parent_guardian_educator. User metadata does not grant access; Auth UID
// remains the sole owner source, and the user type only classifies own-device data.
const existingProductAccount = await makeHandler({
  accountType: null,
  userAccountType: "adult_parent_guardian_educator",
})(request());
assert.equal(existingProductAccount.status, 200);
assert.equal((await existingProductAccount.json()).archive.manifest.accountScope.subjectRef, owner);

// Parent-managed SPA accounts use parent_managed_child in user metadata.
const parentMetadataResponse = await makeHandler({
  accountType: null,
  userAccountType: "parent_managed_child",
  userAgeBand: "parent_managed",
})(request());
assert.equal(parentMetadataResponse.status, 200);
const parentMetadata = await parentMetadataResponse.json();
assert.equal(
  parentMetadata.archive.manifest.perSourceStatus.find(item => item.sourceId === "parent_managed_device_state").status,
  "pending",
);
assert.equal(parentMetadata.archive.manifest.accountScope.subjectRef, owner);

// Future non-parent roles still retain access to their own verified account export.
const unfamiliarMetadata = await makeHandler({ accountType: "future_role_v2" })(request());
assert.equal(unfamiliarMetadata.status, 200);
assert.equal(adminClientCreations, 7);

console.log("Account-export preview handler passed: live SPA metadata compatibility, Auth-derived owner, one cached database snapshot, strict optional device handoff, server-attached identity, device identity/secret redaction, owner/parent-scoped sources and always-incomplete preview receipts.");
