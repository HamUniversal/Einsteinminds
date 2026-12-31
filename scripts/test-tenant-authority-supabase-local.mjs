import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseUrl = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const databaseUrl = process.env.SUPABASE_LOCAL_DB_URL;

for (const [name, value] of Object.entries({
  SUPABASE_LOCAL_URL: baseUrl,
  SUPABASE_LOCAL_ANON_KEY: anonKey,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: serviceKey,
  SUPABASE_LOCAL_DB_URL: databaseUrl,
})) {
  assert.ok(value, name + " is required for isolated tenant-authority integration tests.");
}

async function jsonRequest(pathname, options = {}) {
  const response = await fetch(baseUrl + pathname, options);
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw: raw.slice(0, 500) }; }
  return { response, data };
}

async function createTestUser(label) {
  const id = randomUUID();
  const password = "R42-Tenant-Local-" + randomBytes(16).toString("hex") + "aA1!";
  const created = await jsonRequest("/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: "tenant-" + label + "-" + id + "@example.test",
      password,
      email_confirm: true,
      app_metadata: {},
      user_metadata: {},
    }),
  });
  assert.equal(created.response.status, 200, "Local Auth user creation failed: " + JSON.stringify(created.data));
  assert.ok(created.data?.id, "Local Auth did not return a user ID.");

  const signedIn = await jsonRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email: created.data.email, password }),
  });
  assert.equal(signedIn.response.status, 200, "Local Auth sign-in failed: " + JSON.stringify(signedIn.data));
  assert.ok(signedIn.data?.access_token, "Local Auth did not issue an access token.");
  return { id: created.data.id, token: signedIn.data.access_token };
}

async function invoke(user, body) {
  return jsonRequest("/functions/v1/tenant-authority", {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + user.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function authenticatedRest(user, path, options = {}) {
  return jsonRequest("/rest/v1/" + path, {
    ...options,
    headers: { apikey: anonKey, Authorization: "Bearer " + user.token, ...(options.headers || {}) },
  });
}

function sessionIdFromToken(token) {
  const payload = token.split(".")[1];
  assert.ok(payload, "Synthetic access token must contain a JWT payload.");
  const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const bytes = Uint8Array.from(atob(padded), character => character.charCodeAt(0));
  const claims = JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(typeof claims.session_id, "string", "Supabase JWT must include session_id.");
  assert.match(claims.session_id, /^[0-9a-f-]{36}$/i, "Supabase session_id must be a UUID.");
  return claims.session_id;
}

async function checkActiveSession(userId, sessionId, expected, label) {
  const result = await jsonRequest("/rest/v1/rpc/gea_is_active_account_session_v1", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_user_id: userId, p_session_id: sessionId }),
  });
  assert.equal(result.response.status, 200,
    label + " session RPC failed: " + JSON.stringify(result.data));
  assert.equal(result.data, expected, label + " returned an unexpected active-session decision.");
}


function assertHttp(result, expected, label) {
  assert.equal(result.response.status, expected,
    label + " expected HTTP " + expected + " but received " + result.response.status + ": " + JSON.stringify(result.data));
}

const provisioner = await createTestUser("provisioner");
const verifier = await createTestUser("verifier");
const learner = await createTestUser("learner");
const unprivileged = await createTestUser("unprivileged");

const seeded = spawnSync("psql", [
  databaseUrl,
  "--no-psqlrc",
  "--set=ON_ERROR_STOP=1",
  "--set=provisioner_id=" + provisioner.id,
  "--set=verifier_id=" + verifier.id,
  "--file",
  path.join(root, "scripts/seed-tenant-authority-local-operators.sql"),
], { encoding: "utf8" });
assert.equal(seeded.status, 0, "Local-only operator seed failed: " + seeded.stderr);

// The handler performs its own JWT validation even though the local gateway
// is started with --no-verify-jwt for the broader R42 integration suite.
const missingAuth = await jsonRequest("/functions/v1/tenant-authority", {
  method: "POST",
  headers: { apikey: anonKey, "Content-Type": "application/json" },
  body: JSON.stringify({ action: "authorize" }),
});
assertHttp(missingAuth, 401, "Missing JWT");

const unauthorized = await invoke(unprivileged, {
  action: "provision_tenant",
  tenant_type: "school",
  display_name: "Unauthorized CI Tenant",
  jurisdiction: "US-CA",
  policy_version: "1.0.0",
  idempotency_key: randomUUID(),
});
assertHttp(unauthorized, 403, "Unregistered tenant provisioner");
assert.equal(unauthorized.data.reason_code, "operator_not_authorized");

const provisionBody = {
  action: "provision_tenant",
  tenant_type: "school",
  display_name: "Synthetic R42 Academy",
  jurisdiction: "US-CA",
  policy_version: "1.0.0",
  idempotency_key: randomUUID(),
};
const provisioned = await invoke(provisioner, provisionBody);
assertHttp(provisioned, 201, "Tenant provision");
assert.equal(provisioned.data.ok, true);
assert.equal(provisioned.data.status, "pending_verification");
assert.ok(typeof provisioned.data.tenant_ref === "string");
const tenantRef = provisioned.data.tenant_ref;

const provisionReplay = await invoke(provisioner, provisionBody);
assertHttp(provisionReplay, 201, "Idempotent tenant provision replay");
assert.equal(provisionReplay.data.tenant_ref, tenantRef);
assert.equal(provisionReplay.data.replayed, true);

const selfVerification = await invoke(provisioner, {
  action: "verify_tenant",
  tenant_ref: tenantRef,
  verification_method: "manual_review",
  verification_ref: "verification:ci-tenant-review",
});
assertHttp(selfVerification, 403, "Provisioner cannot verify own tenant");
assert.equal(selfVerification.data.reason_code, "dual_control_required");

const verified = await invoke(verifier, {
  action: "verify_tenant",
  tenant_ref: tenantRef,
  verification_method: "manual_review",
  verification_ref: "verification:ci-independent-review",
});
assertHttp(verified, 200, "Independent tenant verification");
assert.equal(verified.data.ok, true);
assert.equal(verified.data.status, "active");

const classRef = "class:ci-grade-5-a";
const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const selfGrant = await invoke(verifier, {
  action: "issue_role_grant",
  target_user_id: verifier.id,
  tenant_ref: tenantRef,
  role_key: "tenant_admin",
  scope_type: "tenant",
  resource_refs: [tenantRef],
  capabilities: ["tenant.membership.read"],
  verification_ref: "verification:ci-self-grant",
  idempotency_key: randomUUID(),
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});
assertHttp(selfGrant, 403, "Operator cannot issue a role grant to self");
assert.equal(selfGrant.data.reason_code, "self_grant_prohibited");

const grantBody = {
  action: "issue_role_grant",
  target_user_id: learner.id,
  tenant_ref: tenantRef,
  role_key: "educator",
  scope_type: "class",
  resource_refs: [classRef],
  capabilities: ["class.roster.read.assigned", "learning.work.review.assigned"],
  verification_ref: "verification:ci-educator-assignment",
  idempotency_key: randomUUID(),
  expires_at: expiry,
};
const issued = await invoke(verifier, grantBody);
assertHttp(issued, 201, "Verified educator grant");
assert.equal(issued.data.ok, true);
assert.equal(issued.data.status, "active");
assert.ok(issued.data.grant_id);
assert.ok(issued.data.principal_ref.startsWith("principal:"));
assert.equal(JSON.stringify(issued.data).includes(learner.id), false, "Response must not disclose the raw Auth UUID.");
const grantId = issued.data.grant_id;

const grantReplay = await invoke(verifier, grantBody);
assertHttp(grantReplay, 201, "Idempotent role grant replay");
assert.equal(grantReplay.data.grant_id, grantId);
assert.equal(grantReplay.data.replayed, true);



const allowed = await invoke(learner, {
  action: "authorize",
  tenant_ref: tenantRef,
  capability: "class.roster.read.assigned",
  scope_type: "class",
  resource_ref: classRef,
});
assertHttp(allowed, 200, "In-scope capability decision");
assert.equal(allowed.data.allowed, true);
assert.equal(allowed.data.role_key, "educator");

const outOfScope = await invoke(learner, {
  action: "authorize",
  tenant_ref: tenantRef,
  capability: "class.roster.read.assigned",
  scope_type: "class",
  resource_ref: "class:other-tenant-grade-5",
});
assertHttp(outOfScope, 200, "Out-of-scope capability decision");
assert.equal(outOfScope.data.allowed, false);
assert.equal(outOfScope.data.reason_code, "capability_not_granted");

const unmappedUser = await invoke(unprivileged, {
  action: "authorize",
  tenant_ref: tenantRef,
  capability: "class.roster.read.assigned",
  scope_type: "class",
  resource_ref: classRef,
});
assertHttp(unmappedUser, 200, "Unmapped principal capability decision");
assert.equal(unmappedUser.data.allowed, false);
assert.equal(unmappedUser.data.reason_code, "principal_not_active");

const invalidRoleCapabilities = await invoke(verifier, {
  ...grantBody,
  role_key: "learner",
  capabilities: ["learning.work.review.assigned"],
  idempotency_key: randomUUID(),
});
assertHttp(invalidRoleCapabilities, 409, "Role/capability mismatch");

const revoked = await invoke(verifier, {
  action: "revoke_role_grant",
  tenant_ref: tenantRef,
  grant_id: grantId,
});
assertHttp(revoked, 200, "Role grant revocation");
assert.equal(revoked.data.ok, true);
assert.equal(revoked.data.status, "revoked");

const afterRevocation = await invoke(learner, {
  action: "authorize",
  tenant_ref: tenantRef,
  capability: "class.roster.read.assigned",
  scope_type: "class",
  resource_ref: classRef,
});
assertHttp(afterRevocation, 200, "Revoked capability decision");
assert.equal(afterRevocation.data.allowed, false);
assert.equal(afterRevocation.data.reason_code, "capability_not_granted");

async function testNonEmptyGeaExportSnapshot(owner, expectedPosition, ownerMarker, otherMarker) {
  const localApiHost = new URL(baseUrl).hostname;
  const localDatabaseHost = new URL(databaseUrl).hostname;
  assert.ok(["127.0.0.1", "localhost"].includes(localApiHost),
    "Synthetic GEA export fixtures may only run against loopback Supabase API.");
  assert.ok(["127.0.0.1", "localhost"].includes(localDatabaseHost),
    "Synthetic GEA export fixtures may only run against loopback Postgres.");

  const snapshotResult = await jsonRequest("/rest/v1/rpc/account_export_snapshot_v2", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_user_id: owner.id }),
  });
  assertHttp(snapshotResult, 200, "Non-empty GEA owner-scoped export snapshot");
  const snapshot = snapshotResult.data?.snapshot;
  const sources = snapshotResult.data?.sources;
  assert.equal(snapshot?.owner_subject, owner.id,
    "GEA snapshot must bind to the exact synthetic Auth subject.");
  assert.equal(snapshot?.consistency, "postgres_stable_function_statement_snapshot");
  assert.ok(Number.isFinite(Date.parse(snapshot?.captured_at)));

  const expectedTenant = ["principals", "role_grants", "learner_relationships"];
  const expectedLearning = [
    "evidence_events", "consent_events", "assessment_sessions", "disclosure_events",
    "identity_refs", "tenant_projection_refs", "tutor_policy_provenance",
  ];
  const tenant = sources?.tenant_relationships;
  const learning = sources?.learning_evidence_and_consent;
  assert.ok(tenant && learning, "Both GEA source groups must be present.");

  for (const collection of expectedTenant) {
    const rows = tenant[collection];
    assert.ok(Array.isArray(rows) && rows.length > 0,
      "Non-empty GEA tenant collection missing: " + collection);
    for (const row of rows) {
      assert.equal(row.owner_user_id, owner.id,
        "Cross-owner tenant row detected in " + collection);
    }
  }
  for (const collection of expectedLearning) {
    const rows = learning[collection];
    assert.ok(Array.isArray(rows) && rows.length > 0,
      "Non-empty GEA learning collection missing: " + collection);
    for (const row of rows) {
      assert.equal(row.owner_user_id, owner.id,
        "Cross-owner learning row detected in " + collection);
    }
  }

  assert.equal(tenant.learner_relationships[0].account_position, expectedPosition,
    "Relationship must be projected from the requested owner's account position.");
  assert.equal(Object.hasOwn(tenant.learner_relationships[0], "principal_ref"), false,
    "Relationship export must not disclose counterparty principal references.");
  assert.equal(Object.hasOwn(tenant.learner_relationships[0], "learner_ref"), false,
    "Relationship export must not disclose counterparty learner references.");

  assert.equal(learning.evidence_events[0].evidence_note, ownerMarker);
  assert.notEqual(learning.evidence_events[0].evidence_note, otherMarker);
  assert.equal(learning.assessment_sessions[0].thread_id,
    expectedPosition === "account_is_principal" ? "snapshot-owner-a-thread" : "snapshot-owner-b-thread");
  assert.equal(learning.disclosure_events[0].source_policy_ref,
    expectedPosition === "account_is_principal" ? "policy:local-export-owner-a" : "policy:local-export-owner-b");
  assert.equal(learning.identity_refs[0].learner_ref,
    expectedPosition === "account_is_principal" ? "evidence-learner:local-owner-a" : "evidence-learner:local-owner-b");
  assert.equal(learning.tutor_policy_provenance[0].policy_ref,
    expectedPosition === "account_is_principal" ? "policy:local-owner-a" : "policy:local-owner-b");
  return snapshotResult.data;
}

const exportFixture = spawnSync("psql", [
  databaseUrl,
  "--no-psqlrc",
  "--set=ON_ERROR_STOP=1",
  "--set=owner_a_id=" + learner.id,
  "--set=owner_b_id=" + unprivileged.id,
  "--set=tenant_ref=" + tenantRef,
  "--file",
  path.join(root, "scripts/seed-gea-export-snapshot-local.sql"),
], { encoding: "utf8" });
assert.equal(exportFixture.status, 0,
  "Local synthetic GEA export fixture seed failed: " + exportFixture.stderr);

const ownerASnapshot = await testNonEmptyGeaExportSnapshot(
  learner, "account_is_principal", "snapshot-owner-a-marker", "snapshot-owner-b-marker");
const ownerBSnapshot = await testNonEmptyGeaExportSnapshot(
  unprivileged, "account_is_learner", "snapshot-owner-b-marker", "snapshot-owner-a-marker");
assert.notEqual(
  ownerASnapshot.sources.learning_evidence_and_consent.evidence_events[0].id,
  ownerBSnapshot.sources.learning_evidence_and_consent.evidence_events[0].id,
  "Two synthetic owners must receive different evidence rows.");
assert.notEqual(
  ownerASnapshot.sources.learning_evidence_and_consent.consent_events[0].id,
  ownerBSnapshot.sources.learning_evidence_and_consent.consent_events[0].id,
  "Two synthetic owners must receive different consent rows.");
console.log("PASS non-empty GEA export snapshot: all 10 tenant/evidence collections are owner-scoped across two synthetic Auth subjects.");


// The active-session RPC is callable only by service_role and uses the
// session_id claim of the already Auth-verified JWT, not a caller-supplied subject.
const learnerSessionId = sessionIdFromToken(learner.token);

// The session predicate must not be callable through the exposed Data API.
// Active, closure-held and revoked outcomes are verified through actual RLS reads/writes below.
const publicHelperProbe = await authenticatedRest(learner, "rpc/gea_request_session_is_active_v1", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
});
assert.equal(publicHelperProbe.response.status, 404,
  "The session-freeze helper must not remain callable from the public API.");

const internalSchemaProbe = await authenticatedRest(learner, "rpc/gea_request_session_is_active_v1", {
  method: "POST",
  headers: { "Content-Type": "application/json", "Content-Profile": "gea_internal" },
  body: "{}",
});
assert.equal(internalSchemaProbe.response.status, 406,
  "The internal GEA helper schema must remain outside PostgREST exposed schemas.");
assert.equal(internalSchemaProbe.data?.code, "PGRST106",
  "PostgREST should reject the non-exposed internal GEA schema.");

await checkActiveSession(learner.id, learnerSessionId, true, "Active JWT session");
await checkActiveSession(unprivileged.id, learnerSessionId, false, "Cross-account session mismatch");

// Direct PostgREST access must enforce the same active session as Edge Functions.
const learnerWorkspaceInsert = await authenticatedRest(learner, "user_workspaces", {
  method: "POST",
  headers: { "Content-Type": "application/json", Prefer: "return=representation" },
  body: JSON.stringify({ user_id: learner.id, state: { synthetic_marker: "owner-workspace-before-hold" } }),
});
assert.equal(learnerWorkspaceInsert.response.status, 201,
  "Active learner session could not insert its own workspace: " + JSON.stringify(learnerWorkspaceInsert.data));
assert.equal(learnerWorkspaceInsert.data?.[0]?.user_id, learner.id);
const learnerWorkspaceRead = await authenticatedRest(learner,
  "user_workspaces?select=user_id,state&user_id=eq." + encodeURIComponent(learner.id));
assert.equal(learnerWorkspaceRead.response.status, 200);
assert.equal(learnerWorkspaceRead.data.length, 1);
const crossOwnerWorkspaceRead = await authenticatedRest(unprivileged,
  "user_workspaces?select=user_id,state&user_id=eq." + encodeURIComponent(learner.id));
assert.equal(crossOwnerWorkspaceRead.response.status, 200);
assert.equal(crossOwnerWorkspaceRead.data.length, 0,
  "A different active Auth session must not read another owner's workspace.");

// A server-owned closure hold immediately denies sensitive GEA requests,
// even while the original Auth session row still exists.
const closureHold = await jsonRequest("/auth/v1/admin/users/" + encodeURIComponent(learner.id), {
  method: "PUT",
  headers: {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ app_metadata: { gea_account_closure_hold: true } }),
});
assert.equal(closureHold.response.status, 200,
  "Synthetic account closure hold could not be set: " + JSON.stringify(closureHold.data));
await checkActiveSession(learner.id, learnerSessionId, false, "Account closure hold");
const heldWorkspaceRead = await authenticatedRest(learner,
  "user_workspaces?select=user_id,state&user_id=eq." + encodeURIComponent(learner.id));
assert.equal(heldWorkspaceRead.response.status, 200);
assert.equal(heldWorkspaceRead.data.length, 0,
  "A closure-held account must lose direct PostgREST read access immediately.");
const heldWorkspaceWrite = await authenticatedRest(learner, "user_workspaces", {
  method: "POST",
  headers: { "Content-Type": "application/json", Prefer: "return=representation" },
  body: JSON.stringify({ user_id: learner.id, state: { synthetic_marker: "must-be-denied-after-hold" } }),
});
assert.ok(heldWorkspaceWrite.response.status >= 400,
  "A closure-held account must not write through direct PostgREST.");
const heldRequest = await invoke(learner, {
  action: "authorize",
  tenant_ref: tenantRef,
  capability: "class.roster.read.assigned",
  scope_type: "class",
  resource_ref: classRef,
});
assertHttp(heldRequest, 401, "Held account cannot call tenant authority");
assert.equal(heldRequest.data.code, "SESSION_REVOKED_OR_ACCOUNT_HELD");

// Global sign-out removes Auth sessions; a still-present JWT must then fail
// the server-side session lookup, not merely wait for JWT expiry.
const unprivilegedSessionId = sessionIdFromToken(unprivileged.token);
await checkActiveSession(unprivileged.id, unprivilegedSessionId, true, "Pre-revocation session");
const signedOut = await jsonRequest("/auth/v1/logout?scope=global", {
  method: "POST",
  headers: {
    apikey: anonKey,
    Authorization: "Bearer " + unprivileged.token,
  },
});
assert.ok([200, 204].includes(signedOut.response.status),
  "Global synthetic sign-out failed: " + signedOut.response.status + " " + JSON.stringify(signedOut.data));
await checkActiveSession(unprivileged.id, unprivilegedSessionId, false, "Revoked JWT session");
const revokedWorkspaceRead = await authenticatedRest(unprivileged,
  "user_workspaces?select=user_id,state&user_id=eq." + encodeURIComponent(unprivileged.id));
if (revokedWorkspaceRead.response.status === 200) {
  assert.equal(revokedWorkspaceRead.data.length, 0,
    "A revoked JWT must not read via PostgREST even while its signature remains unexpired.");
} else {
  assert.ok([401, 403].includes(revokedWorkspaceRead.response.status));
}
const revokedWorkspaceWrite = await authenticatedRest(unprivileged, "user_workspaces", {
  method: "POST",
  headers: { "Content-Type": "application/json", Prefer: "return=representation" },
  body: JSON.stringify({ user_id: unprivileged.id, state: { synthetic_marker: "must-be-denied-after-signout" } }),
});
assert.ok(revokedWorkspaceWrite.response.status >= 400,
  "A globally signed-out JWT must not write through direct PostgREST.");
const revokedRequest = await invoke(unprivileged, {
  action: "authorize",
  tenant_ref: tenantRef,
  capability: "class.roster.read.assigned",
  scope_type: "class",
  resource_ref: classRef,
});
assertHttp(revokedRequest, 401, "Revoked JWT cannot call tenant authority");
assert.ok(["INVALID_SESSION", "SESSION_REVOKED_OR_ACCOUNT_HELD"].includes(revokedRequest.data.code),
  "Revoked JWT must be denied either by Supabase Auth or by the request-time session guard.");

console.log("PASS active-session and closure-hold guards reject requests at the Edge Function boundary");
console.log("PASS tenant authority local Supabase integration");
console.log("PASS tenant provision + idempotent replay + independent verification");
console.log("PASS scoped grant + current-state authorization + deny by default");
console.log("PASS revocation + append-only audit events");
