import {
  ACCOUNT_EXPORT_SOURCE_IDS,
  buildAccountExportArchive,
  verifyAccountExportArchive,
} from "./account-export-core.mjs";
import { buildAccountExportFromGateways } from "./account-export-orchestrator.mjs";
import { projectPostgresAccountExportRows } from "./account-export-postgres-source-map.mjs";
import { inspectAccountExportWorkspaceV1 } from "./account-export-workspace-schema-v1.mjs";
import { createAccountExportPreviewHandler } from "./account-export-preview-handler.mjs";

const OWNER = "10000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const GENERATED_AT = "2026-12-24T00:00:00.000Z";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message + " Expected " + JSON.stringify(expected) + "; received " + JSON.stringify(actual));
  }
}

function assertThrows(fn: () => unknown, expectedMessage: string) {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  assert(caught instanceof Error, "Expected operation to throw.");
  assert(caught.message.includes(expectedMessage), "Expected error containing " + expectedMessage + "; received " + caught.message);
}

function previewEnvironment(overrides: Record<string, string> = {}) {
  return {
    SUPABASE_URL: "https://ndbqwonnbxhrcgzhnulb.supabase.co",
    SUPABASE_ANON_KEY: "test-publishable-key",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
    ACCOUNT_EXPORT_PREVIEW_ENABLED: "true",
    ...overrides,
  };
}

function syntheticUser() {
  return {
    id: OWNER,
    email: "synthetic-learner@example.invalid",
    identities: [{ provider: "email" }],
    app_metadata: {},
    user_metadata: {},
  };
}

function snapshotSources(ownerSubject: string) {
  return {
    profile: {
      records: [{
        id: ownerSubject,
        display_name: "Synthetic Learner",
        created_at: GENERATED_AT,
        password_hash: "must-never-export",
        reviewer_email: "third-party@example.invalid",
      }],
    },
    cloud_workspace: {
      records: [{
        user_id: ownerSubject,
        state: { lang: "en", theme: "dark", route: "home", user: { saved: ["saved-resource-owner"] } },
        created_at: GENERATED_AT,
        updated_at: GENERATED_AT,
      }],
    },
    saved_resource_metadata: {
      records: [{
        owner_user_id: ownerSubject,
        id: "saved-resource-owner",
        canonical_url: "https://learn.example.invalid/",
        official_domain: "learn.example.invalid",
        name: "Synthetic Saved Resource",
        resource_type: "website",
        directory_description: "Synthetic account-scoped catalogue fixture",
        is_published: true,
      }],
    },
    ask_usage: { records: [] },
    entitlements: { records: [] },
    paypal_subscription_metadata: { records: [] },
    institutional_access_request: { records: [] },
    provider_directory_submission: { records: [] },
    resource_contribution_submission: {
      submissions: [],
      items: [],
      audit: [],
    },
    tenant_relationships: {
      principals: [{
        owner_user_id: ownerSubject,
        principal_ref: "principal:synthetic-owner",
        status: "active",
        created_at: GENERATED_AT,
        updated_at: GENERATED_AT,
      }],
      role_grants: [{
        owner_user_id: ownerSubject,
        grant_id: "synthetic-grant",
        tenant_ref: "tenant:synthetic",
        tenant_type: "school",
        tenant_display_name: "Synthetic School",
        tenant_jurisdiction: "US-CA",
        role_key: "learner",
        scope_type: "tenant",
        scope_ref_count: 1,
        include_descendants: false,
        capabilities: ["learning.workspace.read.self"],
        status: "active",
        verification_status: "verified",
        verification_method: "manual_review",
        policy_version: "1.0.0",
        issued_at: GENERATED_AT,
        valid_from: GENERATED_AT,
        expires_at: "2027-12-24T00:00:00.000Z",
        revoked_at: null,
      }],
      learner_relationships: [],
    },
    learning_evidence_and_consent: {
      evidence_events: [{
        owner_user_id: ownerSubject,
        id: "synthetic-evidence-event",
        consent_event_id: "synthetic-consent-event",
        thread_id: "synthetic-thread",
        subject_area: "mathematics",
        concept_key: "fractions",
        concept: "Fractions",
        event_type: "check_assessed",
        outcome: "correct",
        independence: "independent",
        independence_basis: "server_assessment_lifecycle",
        support_level: "none",
        assessment_key: "assessment-key",
        context_key: "context-key",
        attempt_key: "attempt-key",
        occurred_at: GENERATED_AT,
        source: "tutor_check",
        schema_version: 1,
        created_at: GENERATED_AT,
      }],
      consent_events: [{
        owner_user_id: ownerSubject,
        id: "synthetic-consent-event",
        event_sequence: 1,
        decision: "granted",
        purpose: "longitudinal_learning_evidence",
        consent_policy_version: "r42-learning-record-v1",
        notice_sha256: "a".repeat(64),
        eligibility_policy_version: "r42-eligibility-v1",
        eligibility_reference_id: "synthetic-eligibility-ref",
        schema_version: 1,
        created_at: GENERATED_AT,
      }],
      assessment_sessions: [],
      disclosure_events: [],
      identity_refs: [],
      tenant_projection_refs: [],
      tutor_policy_provenance: [],
    },
  };
}

function createPreviewHandler(options: {
  enabled?: boolean;
  url?: string;
  authUser?: Record<string, unknown> | null;
  authError?: boolean;
  onRpc?: (name: string, args: Record<string, unknown>) => unknown;
} = {}) {
  const envValues = previewEnvironment({
    ...(options.enabled === false ? { ACCOUNT_EXPORT_PREVIEW_ENABLED: "false" } : {}),
    ...(options.url ? { SUPABASE_URL: options.url } : {}),
  });
  const calls = { authClient: 0, adminClient: 0, getUser: 0, rpc: 0 };
  let rpcOwner: unknown = null;

  const handler = createAccountExportPreviewHandler({
    env: (name: string) => envValues[name as keyof typeof envValues],
    createAuthClient: () => {
      calls.authClient++;
      return {
        auth: {
          getUser: async (token: string) => {
            calls.getUser++;
            assert(token === "synthetic-access-token", "The verified bearer token must be passed to Auth.getUser().");
            if (options.authError) return { data: { user: null }, error: new Error("invalid token") };
            return { data: { user: options.authUser === null ? null : options.authUser || syntheticUser() }, error: null };
          },
        },
      };
    },
    createAdminClient: () => {
      calls.adminClient++;
      return {
        rpc: async (name: string, args: Record<string, unknown>) => {
          calls.rpc++;
          rpcOwner = args.p_user_id;
          if (options.onRpc) return options.onRpc(name, args);
          assert(name === "account_export_snapshot_v2", "Preview must use the single read-only snapshot RPC.");
          return {
            data: {
              snapshot: {
                owner_subject: OWNER,
                captured_at: GENERATED_AT,
                consistency: "postgres_stable_function_statement_snapshot",
              },
              sources: snapshotSources(OWNER),
            },
            error: null,
          };
        },
      };
    },
    now: () => new Date(GENERATED_AT),
    randomUUID: () => "synthetic-export-request-0001",
  });

  return { handler, calls, getRpcOwner: () => rpcOwner };
}

function makeRequest(body = "{}", origin = "https://www.einsteinminds.com") {
  return new Request("https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/account-export-preview", {
    method: "POST",
    headers: {
      Authorization: "Bearer synthetic-access-token",
      "Content-Type": "application/json",
      Origin: origin,
    },
    body,
  });
}

Deno.test("account export source map enforces physical owner and allowlists fields", () => {
  const projected = projectPostgresAccountExportRows({
    sourceId: "profile",
    rows: [{
      id: OWNER,
      display_name: "Synthetic Learner",
      created_at: GENERATED_AT,
      password_hash: "never-project",
      reviewer_email: "third-party@example.invalid",
    }],
    ownerSubject: OWNER,
  });
  assertEquals(projected, [{
    userId: OWNER,
    displayName: "Synthetic Learner",
    createdAt: GENERATED_AT,
  }], "The profile projection must contain only owner-scoped allowlisted fields.");

  assertThrows(() => projectPostgresAccountExportRows({
    sourceId: "profile",
    rows: [{ id: OTHER, display_name: "foreign row" }],
    ownerSubject: OWNER,
  }), "owner_scope_violation");
});

Deno.test("saved-resource metadata must match the verified owner and is minimized", () => {
  const projected = projectPostgresAccountExportRows({
    sourceId: "saved_resource_metadata",
    ownerSubject: OWNER,
    rows: [{
      owner_user_id: OWNER,
      id: "saved-resource-owner",
      canonical_url: "https://learn.example.invalid/",
      name: "Owner saved resource",
      api_key: "never-export",
    }],
  });
  assertEquals(projected.length, 1, "The owner's saved catalogue row should be included.");
  assertEquals(projected[0].userId, OWNER, "The row must stay bound to the authenticated owner.");
  assert(!Object.hasOwn(projected[0], "apiKey"), "Unmapped catalogue fields must not enter the archive.");
  assertThrows(() => projectPostgresAccountExportRows({
    sourceId: "saved_resource_metadata",
    ownerSubject: OWNER,
    rows: [{ owner_user_id: OTHER, id: "foreign-saved-resource", name: "Foreign row" }],
  }), "owner_scope_violation");
});

Deno.test("account export contribution children require owner-derived submission IDs", () => {
  const projected = projectPostgresAccountExportRows({
    sourceId: "resource_contribution_submission",
    collection: "items",
    ownerSubject: OWNER,
    relatedSubmissionIds: ["submission-owned-by-owner"],
    rows: [{
      submission_id: "submission-owned-by-owner",
      resource_id: "resource-1",
      category_id: "category-1",
      created_resource: true,
      actor_id: OTHER,
    }],
  });
  assert(projected.length === 1, "A child row under an owner-scoped parent should be included.");
  assert(!Object.hasOwn(projected[0], "actorId"), "Third-party actor identity must not be projected.");
  assert(!Object.hasOwn(projected[0], "actor_id"), "Unmapped physical columns must not be projected.");

  assertThrows(() => projectPostgresAccountExportRows({
    sourceId: "resource_contribution_submission",
    collection: "items",
    ownerSubject: OWNER,
    relatedSubmissionIds: ["submission-owned-by-owner"],
    rows: [{ submission_id: "foreign-submission", resource_id: "r", category_id: "c" }],
  }), "submission_scope_violation");
  assertThrows(() => projectPostgresAccountExportRows({
    sourceId: "resource_contribution_submission",
    collection: "items",
    ownerSubject: OWNER,
    relatedSubmissionIds: ["submission-owned-by-owner", "submission-owned-by-owner"],
    rows: [],
  }), "invalid_submission_scope");
});

Deno.test("GEA export source map is owner-scoped and strips counterparty identity", () => {
  const membership = projectPostgresAccountExportRows({
    sourceId: "tenant_relationships",
    collection: "role_grants",
    ownerSubject: OWNER,
    rows: [{
      owner_user_id: OWNER,
      grant_id: "grant-1",
      tenant_ref: "tenant:school",
      tenant_display_name: "Synthetic School",
      role_key: "learner",
      issuer_ref: "issuer-other-party",
      verified_by_ref: "reviewer-other-party",
    }],
  });
  assert(membership.length === 1, "A grant for the verified owner's principal should be exportable.");
  assert(membership[0].userId === OWNER, "The owner must remain bound to the verified subject.");
  assert(!Object.hasOwn(membership[0], "issuerRef"), "Third-party issuer identity must never enter the archive.");
  assert(!Object.hasOwn(membership[0], "verifiedByRef"), "Third-party verifier identity must never enter the archive.");

  assertThrows(() => projectPostgresAccountExportRows({
    sourceId: "learning_evidence_and_consent",
    collection: "evidence_events",
    ownerSubject: OWNER,
    rows: [{ owner_user_id: OTHER, id: "foreign-evidence" }],
  }), "owner_scope_violation");
});

Deno.test("account export archive sanitizes credentials and detects post-build tampering", async () => {
  const archive = await buildAccountExportArchive({
    authContext: { verified: true, subject: OWNER },
    request: { exportRequestId: "synthetic-export-1", generatedAt: GENERATED_AT },
    sourceResults: {
      auth_identity: {
        state: "loaded",
        records: [{
          subject: OWNER,
          email: "synthetic-learner@example.invalid",
          linkedProviders: ["email"],
          password: "never-export",
          accessToken: "never-export",
          reviewerEmail: "third-party@example.invalid",
        }],
      },
    },
  });

  assert(ACCOUNT_EXPORT_SOURCE_IDS.length === 26, "The manifest must retain the exact versioned source catalog.");
  for (const sourceId of ["classic_local_workspace_state", "classic_session_chat_history", "classic_legacy_archive"]) {
    assert(ACCOUNT_EXPORT_SOURCE_IDS.includes(sourceId), "The manifest must include the inventoried Classic source " + sourceId + ".");
  }
  assert(archive.manifest.schemaVersion === "1.2.0", "Lifecycle source coverage must use the versioned export schema.");
  assert(archive.manifest.status === "incomplete", "Missing or unverified sources must never yield a complete archive.");
  assert(archive.manifest.lifecycleExportCoverage.some((source: Record<string, unknown>) => source.sourceId === "runtime_logs" && source.status !== "completed"), "Unverified external sources must remain visible in the completeness receipt.");
  assert(archive.payload.authIdentity.subject === OWNER, "The identity must match the server-verified subject.");
  assert(!Object.hasOwn(archive.payload.authIdentity, "password"), "Password fields must be removed.");
  assert(!Object.hasOwn(archive.payload.authIdentity, "accessToken"), "Token fields must be removed.");
  assert(!Object.hasOwn(archive.payload.authIdentity, "reviewerEmail"), "Third-party identity fields must be removed.");
  assert(await verifyAccountExportArchive(archive), "The manifest checksums should verify before mutation.");
  const falselyComplete = { ...archive, manifest: { ...archive.manifest, status: "complete" } };
  assert(!(await verifyAccountExportArchive(falselyComplete)), "An archive with unverified required sources must not pass verification when labelled complete.");

  archive.payload.authIdentity.email = "tampered@example.invalid";
  assert(!(await verifyAccountExportArchive(archive)), "A modified payload must fail checksum verification.");
});

Deno.test("account export includes only catalogue records selected by the owner's saved IDs", async () => {
  const archive = await buildAccountExportArchive({
    authContext: { verified: true, subject: OWNER },
    request: { exportRequestId: "synthetic-saved-resource-export", generatedAt: GENERATED_AT },
    sourceResults: {
      auth_identity: {
        state: "loaded",
        records: [{ subject: OWNER, email: "owner@example.invalid", linkedProviders: ["email"] }],
      },
      cloud_workspace: {
        state: "loaded",
        records: [{
          userId: OWNER,
          state: { user: { saved: ["saved-resource-owner"] } },
          revision: "cloud-saved-resource-r1",
        }],
      },
      saved_resource_metadata: {
        state: "loaded",
        records: [
          { userId: OWNER, id: "saved-resource-owner", name: "Owner saved resource" },
          { userId: OWNER, id: "not-in-owner-saved-list", name: "Unselected resource" },
          { userId: OTHER, id: "other-account-resource", name: "Other account resource" },
        ],
      },
    },
  });

  assertEquals(
    archive.payload.savedResources.map((row: Record<string, unknown>) => row.id),
    ["saved-resource-owner"],
    "Only catalogue metadata for the authenticated owner's saved IDs may be exported.",
  );
  const sourceStatus = archive.manifest.perSourceStatus.find(
    (row: Record<string, unknown>) => row.sourceId === "saved_resource_metadata",
  );
  assert(sourceStatus?.status === "completed", "The owner-scoped catalogue source should have a completed read receipt.");
});

Deno.test("account export discards all pages when a later page violates owner scope", async () => {
  const sourceGateway = {
    async readPage(query: Record<string, unknown>) {
      if (query.sourceId === "profile") {
        if (query.cursor === null) {
          return {
            records: [{ userId: OWNER, displayName: "first page", id: "profile-1" }],
            nextCursor: "1",
          };
        }
        return {
          records: [{ userId: OTHER, displayName: "foreign second page", id: "profile-2" }],
          nextCursor: null,
        };
      }
      if (query.sourceId === "cloud_workspace") {
        return {
          records: [{ userId: OWNER, state: {}, revision: "workspace-1" }],
          nextCursor: null,
        };
      }
      return { records: [], nextCursor: null };
    },
  };
  const result = await buildAccountExportFromGateways({
    authGateway: { getVerifiedUser: async () => syntheticUser() },
    sourceGateway,
    deviceGateway: {
      readCurrentDeviceState: async ({ ownerSubject }: { ownerSubject: string }) => ({
        ownerSubject,
        kind: "standard",
        currentWorkspaceState: {},
        ordinaryPreferences: { lang: "en" },
        revision: "device-1",
      }),
    },
    request: { exportRequestId: "synthetic-export-2", generatedAt: GENERATED_AT },
  });

  const profileReceipt = result.executionReceipt.sourceReads.find((item: Record<string, unknown>) =>
    item.sourceId === "profile" && item.collection === "records"
  );
  assert(profileReceipt?.status === "failed", "The source receipt must fail closed after a later-page owner violation.");
  assert(profileReceipt?.partialDataDiscarded === true, "Earlier pages must be discarded after any later-page failure.");
  assert(profileReceipt?.itemCount === 0, "A failed source receipt must report zero exported rows.");
  assertEquals(result.archive.payload.profile, [], "No partial profile records may remain in the archive.");
  assert(result.archive.manifest.status === "incomplete", "The resulting archive must remain incomplete.");
});

Deno.test("account export preview is default-off before Auth or service-role clients are created", async () => {
  const { handler, calls } = createPreviewHandler({ enabled: false });
  const response = await handler(makeRequest());
  assert(response.status === 404, "An unset/false preview gate must return 404.");
  assertEquals(calls, { authClient: 0, adminClient: 0, getUser: 0, rpc: 0 }, "The disabled route must perform no Auth or database work.");
});

Deno.test("account export preview accepts only the active Acceptance project as an additional staging target", async () => {
  const { handler, calls } = createPreviewHandler({
    enabled: true,
    url: "https://vtxgzbpywzfsxuqrbcfn.supabase.co",
    authError: true,
  });
  const response = await handler(makeRequest());
  assert(response.status === 401, "Acceptance must pass the project allowlist and reach Supabase Auth verification.");
  assert(calls.authClient === 1 && calls.getUser === 1, "Acceptance must be checked with the provided bearer token.");
  assert(calls.adminClient === 0 && calls.rpc === 0, "Failed Auth must not reach the service-role snapshot RPC.");
});

Deno.test("account export preview remains default-off on the active Acceptance project", async () => {
  const { handler, calls } = createPreviewHandler({
    enabled: false,
    url: "https://vtxgzbpywzfsxuqrbcfn.supabase.co",
  });
  const response = await handler(makeRequest());
  assert(response.status === 404, "Acceptance preview must remain disabled unless explicitly enabled.");
  assertEquals(calls, { authClient: 0, adminClient: 0, getUser: 0, rpc: 0 }, "The disabled Acceptance route must perform no Auth or database work.");
});

Deno.test("account export preview rejects production project URLs even when its flag is enabled", async () => {
  const { handler, calls } = createPreviewHandler({
    enabled: true,
    url: "https://fxxjainrhtdezyzbqynn.supabase.co",
  });
  const response = await handler(makeRequest());
  assert(response.status === 404, "The preview must be staging-only.");
  assert(calls.authClient === 0 && calls.adminClient === 0 && calls.rpc === 0,
    "A production URL must be rejected before creating any client.");
});

Deno.test("account export preview does not create service-role clients after failed Auth verification", async () => {
  const { handler, calls } = createPreviewHandler({ enabled: true, authError: true });
  const response = await handler(makeRequest());
  assert(response.status === 401, "Invalid bearer tokens must be rejected.");
  assert(calls.authClient === 1 && calls.getUser === 1, "The bearer token must be verified through Supabase Auth.");
  assert(calls.adminClient === 0 && calls.rpc === 0, "Failed Auth must never create or use a service-role client.");
});

Deno.test("account export preview rejects caller-supplied identity before creating service-role client", async () => {
  const { handler, calls } = createPreviewHandler({ enabled: true });
  const response = await handler(makeRequest(JSON.stringify({ userId: OTHER })));
  const body = await response.json();
  assert(response.status === 400, "Caller-supplied account identity must be rejected.");
  assert(body.code === "unsupported_request_fields", "The request should identify the unsupported identity field.");
  assert(calls.authClient === 1 && calls.getUser === 1, "Auth must be verified before parsing account snapshot input.");
  assert(calls.adminClient === 0 && calls.rpc === 0, "Rejected request input must not reach the service-role client.");
});

Deno.test("account export preview returns a checksummed incomplete archive and performs read-only snapshot RPC only", async () => {
  const { handler, calls, getRpcOwner } = createPreviewHandler({ enabled: true });
  const response = await handler(makeRequest());
  const body = await response.json();

  assert(response.status === 200, "The staging preview should return a synthetic preview response.");
  assert(body.preview === true && body.deployable === false, "The response must remain preview-only and non-deployable.");
  assert(body.archive?.manifest?.status === "incomplete", "Unattested device state and partial workspace schema must keep the archive incomplete.");
  assert(body.archive?.manifest?.accountScope?.subjectRef === OWNER, "The archive owner must come from verified Auth.");
  assert(body.archive?.payload?.authIdentity?.subject === OWNER, "The payload identity must match verified Auth.");
  assert(body.archive?.payload?.tenantRelationships?.roleGrants?.length === 1,
    "The verified owner's GEA role grant must be included.");
  assert(body.archive?.payload?.tenantRelationships?.roleGrants?.[0]?.scopeRefCount === 1,
    "The archive must disclose scope size without exporting raw counterparty scope references.");
  assert(body.archive?.payload?.learningEvidenceAndConsent?.evidenceEvents?.length === 1,
    "The verified owner's learning evidence must be included.");
  assert(body.archive?.payload?.learningEvidenceAndConsent?.consentEvents?.length === 1,
    "The verified owner's consent history must be included.");
  assert(body.archive?.manifest?.perSourceStatus?.find((item: Record<string, unknown>) => item.sourceId === "tenant_relationships")?.status === "completed",
    "Tenant relationship coverage must be recorded in the manifest.");
  assert(body.archive?.manifest?.perSourceStatus?.find((item: Record<string, unknown>) => item.sourceId === "learning_evidence_and_consent")?.status === "completed",
    "Learning evidence and consent coverage must be recorded in the manifest.");
  assert(!Object.hasOwn(body.archive.payload.profile, "password_hash"), "Unmapped credential columns must not enter the single-record profile payload.");
  assert(body.executionReceipt?.snapshotConsistency === "postgres_stable_function_statement_snapshot",
    "The preview must disclose its database statement-snapshot consistency.");
  assert(body.executionReceipt?.deviceSnapshotAttestation === "not_cryptographically_attested",
    "The current-device provenance limitation must be explicit.");
  assert(body.notice.includes("No data was written or deleted."), "The notice must make the no-write/no-delete boundary explicit.");
  assertEquals(calls, { authClient: 1, adminClient: 1, getUser: 1, rpc: 1 },
    "A preview request should perform only Auth verification and one read-only snapshot RPC.");
  assert(getRpcOwner() === OWNER, "The snapshot RPC owner must be derived from verified Auth, never request input.");
});


Deno.test("workspace schema validates account-owned domain progress and generated notification history", () => {
  const report = inspectAccountExportWorkspaceV1({
    domains: ["math", "eng"],
    chat: [],
    accounts: {},
    notifications: [
      { id: "nt_synthetic_0001", type: "focus", text: "Focus session completed", at: 1798070400000, read: false },
      { id: "nt_synthetic_0002", type: "quota", text: "Daily usage updated", at: 1798070400001, read: true },
    ],
  });
  assert(report.validatedPaths.includes("domains"), "Known learning-domain progress must be covered by the v1 contract.");
  assert(report.validatedPaths.includes("notifications"), "The app-generated notification ledger must be covered by the v1 contract.");
  assert(report.validatedPaths.includes("chat"), "The app's deliberately empty transient chat buffer must be validated as empty.");
  assert(report.validatedPaths.includes("accounts"), "The app's deliberately cleared local account cache must be validated as empty.");
  assert(!report.unverifiedPaths.includes("notifications"), "Valid notification history must no longer force an unverified source status.");

  const invalid = inspectAccountExportWorkspaceV1({
    notifications: [
      { id: "nt_synthetic_0001", type: "unknown-provider-event", text: "x", at: 1798070400000, read: false },
    ],
  });
  assert(invalid.invalidPaths.includes("notifications"), "Unknown notification event types must fail closed.");
  assert(invalid.unverifiedPaths.includes("notifications"), "Invalid notification history must remain explicitly unverified.");
});


Deno.test("account export preview completes owner-supplied bounded Classic session history with explicit provenance", async () => {
  const deviceSnapshot = {
    workspaceState: { lang: "en", theme: "dark", saved: ["synthetic-saved-id"] },
    preferences: { lang: "en", theme: "dark" },
    classicWorkspace: true,
    revision: "synthetic-classic-device-r1",
    sessionHistory: [
      { role: "user", content: "Synthetic learner asks about fractions." },
      {
        role: "assistant",
        content: "A fraction describes part of a whole.",
        resources: [{
          title: "Synthetic Maths Resource",
          url: "https://learn.example.invalid/fractions",
          description: "Synthetic resource description",
        }],
        resourceSearchUsed: true,
        resourceSearchStatus: "completed",
        model: "synthetic-test-model",
      },
    ],
  };
  const { handler, calls, getRpcOwner } = createPreviewHandler({ enabled: true });
  const response = await handler(makeRequest(JSON.stringify({ deviceSnapshot })));
  const body = await response.json();

  assert(response.status === 200, "The bounded Classic device handoff should be accepted.");
  assert(body.archive.payload.classicSessionHistory.length === 2,
    "The verified account's current-device session history should be included.");
  assert(body.archive.manifest.perSourceStatus.find((item: Record<string, unknown>) =>
    item.sourceId === "classic_local_workspace_state")?.status === "unverified",
    "Classic local workspace must be represented but remain unverified pending reconciliation.");
  assert(body.archive.payload.workspace.device.currentWorkspaceState.saved[0] === "synthetic-saved-id",
    "The Classic local workspace must remain in the device snapshot.");
  assert(body.archive.payload.classicSessionHistory[0].content.includes("fractions"),
    "The sanitized user message should be preserved.");
  assert(body.archive.payload.classicSessionHistory[1].resources[0].url === "https://learn.example.invalid/fractions",
    "Only the allowlisted HTTPS resource metadata should be preserved.");
  const classicHistoryStatus = body.archive.manifest.perSourceStatus.find((item: Record<string, unknown>) =>
    item.sourceId === "classic_session_chat_history");
  assert(classicHistoryStatus?.status === "completed",
    "A valid owner-bound current-device handoff must complete the retained session-history source.");
  assert(String(classicHistoryStatus?.disclosure || "").includes("not cryptographically attested"),
    "The archive must disclose that browser sessionStorage provenance is owner-supplied, not cryptographically attested.");
  const preferenceStatus = body.archive.manifest.perSourceStatus.find((item: Record<string, unknown>) =>
    item.sourceId === "ordinary_device_preferences");
  assert(preferenceStatus?.status === "completed",
    "The strictly allowlisted owner-bound device preference object should export independently of workspace-schema completeness.");
  assert(body.archive.payload.devicePreferences.lang === "en");
  assert(body.archive.manifest.status === "incomplete",
    "Supplying session history must not promote the overall archive to complete.");
  assert(body.executionReceipt.sessionHistoryHandoff === "client_supplied_under_verified_auth_session",
    "The execution receipt must disclose the history handoff mode.");
  assert(getRpcOwner() === OWNER, "The snapshot owner must still be derived exclusively from verified Auth.");
  assert(calls.adminClient === 1 && calls.rpc === 1, "A valid handoff must still use one read-only owner-bound snapshot RPC.");
});

Deno.test("account export preview treats an explicit empty retained Ask history array as a completed empty source", async () => {
  const deviceSnapshot = {
    workspaceState: {},
    preferences: {},
    classicWorkspace: true,
    revision: "synthetic-classic-empty-history-r1",
    sessionHistory: [],
  };
  const { handler, getRpcOwner } = createPreviewHandler({ enabled: true });
  const response = await handler(makeRequest(JSON.stringify({ deviceSnapshot })));
  const body = await response.json();

  assert(response.status === 200, "An explicit empty current-device history handoff should be accepted.");
  assert(body.archive.payload.classicSessionHistory.length === 0,
    "An account with no retained Ask history should receive an empty history array.");
  assert(body.archive.manifest.perSourceStatus.find((item: Record<string, unknown>) =>
    item.sourceId === "classic_session_chat_history")?.status === "completed",
    "An explicit empty history array is a successful empty export, not a missing/unverified source.");
  assert(body.archive.manifest.perSourceStatus.find((item: Record<string, unknown>) =>
    item.sourceId === "ordinary_device_preferences")?.status === "completed",
    "An explicit empty preference object is a valid empty preference export.");
  assert(body.archive.manifest.status === "incomplete",
    "Completing empty device sources must not bypass the remaining archive coverage gates.");
  assert(getRpcOwner() === OWNER, "The empty device handoff must still use the Auth-verified account owner.");
});

Deno.test("account export preview rejects unsafe or over-scoped session history before service-role reads", async () => {
  const unsafe = {
    deviceSnapshot: {
      workspaceState: {},
      preferences: { lang: "en" },
      sessionHistory: [{ role: "system", content: "not an exported conversation role" }],
    },
  };
  const { handler, calls } = createPreviewHandler({ enabled: true });
  const response = await handler(makeRequest(JSON.stringify(unsafe)));
  const body = await response.json();

  assert(response.status === 400, "Unsupported session roles must be rejected.");
  assert(body.code === "invalid_session_history", "The response should disclose the session-history validation failure.");
  assert(calls.authClient === 1 && calls.getUser === 1, "The bearer token must be verified before device state is accepted.");
  assert(calls.adminClient === 0 && calls.rpc === 0, "Invalid device history must be rejected before any service-role reads.");
});


Deno.test("device owner mismatch discards both Classic local workspace and Ask session history", async () => {
  const result = await buildAccountExportFromGateways({
    authGateway: { getVerifiedUser: async () => syntheticUser() },
    sourceGateway: {
      async readPage() {
        return { records: [], nextCursor: null };
      },
    },
    deviceGateway: {
      async readCurrentDeviceState() {
        return {
          ownerSubject: OTHER,
          kind: "standard",
          currentWorkspaceState: { saved: ["foreign-saved-id"] },
          ordinaryPreferences: { lang: "en" },
          classicWorkspace: true,
          sessionHistory: [{ role: "user", content: "foreign session content" }],
        };
      },
    },
    request: { exportRequestId: "synthetic-device-owner-mismatch", generatedAt: GENERATED_AT },
  });

  const localWorkspaceStatus = result.archive.manifest.perSourceStatus.find(
    (item: Record<string, unknown>) => item.sourceId === "classic_local_workspace_state",
  );
  const sessionHistoryStatus = result.archive.manifest.perSourceStatus.find(
    (item: Record<string, unknown>) => item.sourceId === "classic_session_chat_history",
  );
  assert(localWorkspaceStatus?.status === "failed", "A mismatched device owner must fail Classic workspace source coverage.");
  assert(sessionHistoryStatus?.status === "failed", "A mismatched device owner must fail Ask history source coverage.");
  assertEquals(result.archive.payload.classicSessionHistory, [], "Foreign session messages must never enter the archive.");
  assert(!Object.hasOwn(result.archive.payload.workspace.device || {}, "currentWorkspaceState"),
    "Foreign local workspace state must never enter the device archive.");
  assert(result.archive.manifest.status === "incomplete", "Owner mismatch must keep archive completeness blocked.");
});


Deno.test("account export preview rejects non-HTTPS resource URLs in Classic session history", async () => {
  const requestBody = {
    deviceSnapshot: {
      workspaceState: {},
      preferences: { lang: "en" },
      classicWorkspace: true,
      sessionHistory: [{
        role: "assistant",
        content: "Synthetic response",
        resources: [{ title: "Unsafe resource", url: "javascript:alert(1)" }],
      }],
    },
  };
  const { handler, calls } = createPreviewHandler({ enabled: true });
  const response = await handler(makeRequest(JSON.stringify(requestBody)));
  const body = await response.json();

  assert(response.status === 400, "Non-HTTPS resource URLs must be rejected.");
  assert(body.code === "invalid_session_history_resources",
    "The response should identify the invalid resource projection.");
  assert(calls.adminClient === 0 && calls.rpc === 0,
    "Unsafe session history must be rejected before service-role reads.");
});
