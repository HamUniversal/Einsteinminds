#!/usr/bin/env node
/**
 * Hosted, acceptance-only authenticated HTTP and positive tenant-authority test
 * for five learner-record/GEA Edge Functions. It creates only reserved synthetic
 * Auth users and a short-lived synthetic tenant, then removes operational rows.
 * Append-only authority audit events are retained; consent/evidence flags stay off.
 *
 * The URL and publishable key are pinned in the workflow. The protected admin
 * credential may be either the legacy service_role JWT or the newer sb_secret
 * API key; both are stored as SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY and never logged.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const TARGET_REF = "vtxgzbpywzfsxuqrbcfn";
const baseUrl = process.env.SUPABASE_ACCEPTANCE_URL || "";
const anonKey = process.env.SUPABASE_ACCEPTANCE_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY || "";

assert.ok(baseUrl && anonKey && serviceKey,
  "Missing dedicated acceptance credentials. Configure the three SUPABASE_ACCEPTANCE_* secrets.");

const parsed = new URL(baseUrl);
assert.equal(parsed.protocol, "https:", "Refusing non-HTTPS Supabase URL.");
assert.equal(parsed.hostname, TARGET_REF + ".supabase.co",
  "SAFETY STOP: this test is locked to Einsteinminds-R42-Acceptance.");

const isSecretApiKey = serviceKey.startsWith("sb_secret_");
assert.ok(isSecretApiKey || serviceKey.split(".").length === 3,
  "Expected either a Supabase secret API key or a legacy service_role JWT.");
if (!isSecretApiKey) {
  const jwtParts = serviceKey.split(".");
  let claims;
  try {
    claims = JSON.parse(Buffer.from(jwtParts[1], "base64url").toString("utf8"));
  } catch {
    throw new Error("Acceptance service-role credential is not a valid JWT.");
  }
  assert.equal(claims.ref, TARGET_REF,
    "SAFETY STOP: service-role credential belongs to a different Supabase project.");
  assert.equal(claims.role, "service_role",
    "Acceptance admin credential is not a service_role JWT.");
}
assert.notEqual(anonKey, serviceKey, "Public and admin credentials must be distinct.");

const apiBase = parsed.origin;
const functions = [
  "tenant-authority",
  "learning-record-consent",
  "learning-record",
  "tenant-learning-evidence",
  "learning-evidence-disclosure",
];
const users = [];
let syntheticTenantRef = null;
let primaryFailure = null;
let cleanupFailed = false;

async function request(pathname, options = {}) {
  const response = await fetch(apiBase + pathname, {
    ...options,
    // Hosted Edge Functions may cold-start or queue after periods of inactivity.
    // Keep the request bounded while allowing a single slow synthetic acceptance call.
    signal: AbortSignal.timeout(60000),
  });
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = { raw: raw.slice(0, 300) };
  }
  return { response, data };
}

function headers(token = anonKey) {
  return {
    apikey: anonKey,
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
    Origin: "https://einsteinminds.com",
  };
}

function adminHeaders() {
  if (isSecretApiKey) {
    // Supabase's new secret API keys belong in apikey only, never Bearer.
    return {
      apikey: serviceKey,
      "Content-Type": "application/json",
    };
  }
  // Legacy service_role JWTs use the public apikey plus admin Bearer JWT.
  return headers(serviceKey);
}

async function verifyAdminCredential() {
  const probe = await request(
    "/auth/v1/admin/users/00000000-0000-4000-8000-000000000000",
    { headers: adminHeaders() },
  );
  assertHttp(probe, 404, "Acceptance Auth Admin credential preflight");
  console.log("PASS: admin credential authenticated against the pinned acceptance project.");
}

function assertHttp(result, status, label) {
  assert.equal(result.response.status, status,
    label + " expected HTTP " + status + " but received " + result.response.status
      + ": " + JSON.stringify(result.data));
}

async function invoke(slug, user, body, idempotencyKey) {
  const requestHeaders = headers(user.token);
  if (idempotencyKey) requestHeaders["Idempotency-Key"] = idempotencyKey;
  return request("/functions/v1/" + slug, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(body),
  });
}

async function createSyntheticUser(label, options = {}) {
  const idempotency = randomUUID();
  const operatorRole = options.operatorRole || null;
  const eligibilityFixture = options.eligibilityFixture === true;
  assert.ok(operatorRole === null || ["provisioner", "verifier"].includes(operatorRole),
    "Only the two documented synthetic acceptance operator fixtures are supported.");
  assert.ok(!eligibilityFixture || (operatorRole === null && label === "eligible-learner"),
    "The synthetic eligibility fixture is restricted to the dedicated learner test identity.");
  const operatorLabel = operatorRole !== null;
  assert.ok(!operatorLabel || label === operatorRole,
    "Synthetic operator label must match its constrained role.");
  const emailDomain = operatorLabel ? "synthetic.invalid" : "example.test";
  const email = "r42-gea-acceptance-" + label + "-" + idempotency + "@" + emailDomain;
  const password = "R42-Acceptance-" + randomBytes(24).toString("hex") + "aA1!";
  const appMetadata = operatorLabel ? {
    r42_gea_acceptance_test: "true",
    r42_gea_acceptance_role: operatorRole,
  } : eligibilityFixture ? {
    r42_gea_acceptance_test: "true",
    r42_gea_acceptance_role: "eligible-learner",
    account_type: "learner_minimum_age",
    learning_record_eligibility_verified: true,
    learning_record_eligibility_policy_version: "r42-eligibility-v1",
    learning_record_eligibility_verified_at: new Date().toISOString(),
    learning_record_eligibility_reference: randomUUID(),
  } : {};
  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      app_metadata: appMetadata,
      user_metadata: {},
    }),
  });
  assert.ok([200, 201].includes(created.response.status),
    "Synthetic Auth user creation failed with HTTP " + created.response.status + ".");
  assert.ok(created.data?.id, "Auth Admin did not return the synthetic user ID.");

  const user = { id: created.data.id, email, token: null };
  users.push(user);

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  assertHttp(signedIn, 200, "Synthetic user sign-in");
  assert.ok(signedIn.data?.access_token, "Auth did not issue a learner JWT.");
  user.token = signedIn.data.access_token;
  return user;
}

async function testMissingJwt() {
  for (const slug of functions) {
    const result = await request("/functions/v1/" + slug, {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json",
        Origin: "https://einsteinminds.com",
      },
      body: JSON.stringify({ action: "status" }),
    });
    assertHttp(result, 401, slug + " missing JWT guard");
    console.log("PASS: " + slug + " rejects a missing JWT (401).");
  }
}

async function testUser(user, otherUser, label) {
  const tenantRef = "acceptance-unseeded-" + randomUUID().replaceAll("-", "");
  const learnerRef = "learner-ref-" + randomUUID().replaceAll("-", "");

  const deniedProvision = await invoke("tenant-authority", user, {
    action: "provision_tenant",
    tenant_type: "school",
    display_name: "Synthetic unauthorized " + label,
    jurisdiction: "US-CA",
    policy_version: "1.0.0",
    idempotency_key: randomUUID(),
  });
  assertHttp(deniedProvision, 403, "Unregistered " + label + " tenant provisioner");
  assert.equal(deniedProvision.data?.reason_code, "operator_not_authorized");
  console.log("PASS: unregistered " + label + " identity cannot provision a tenant.");

  const unknownTenantDecision = await invoke("tenant-authority", user, {
    action: "authorize",
    tenant_ref: tenantRef,
    capability: "class.roster.read.assigned",
    scope_type: "class",
    resource_ref: "class:" + randomUUID().replaceAll("-", ""),
  });
  assertHttp(unknownTenantDecision, 200, "Unknown-tenant authorization decision");
  assert.equal(unknownTenantDecision.data?.allowed, false,
    "An unseeded tenant must never result in an authorization grant.");
  console.log("PASS: " + label + " receives deny-by-default for an unseeded tenant.");

  const forgedAuthoritySubject = await invoke("tenant-authority", user, {
    action: "authorize",
    tenant_ref: tenantRef,
    capability: "class.roster.read.assigned",
    scope_type: "class",
    resource_ref: "class:foreign",
    subject_user_id: otherUser.id,
  });
  assertHttp(forgedAuthoritySubject, 400, "Caller-supplied authority subject");
  assert.equal(forgedAuthoritySubject.data?.code, "INVALID_REQUEST_FIELDS");
  console.log("PASS: tenant authority rejects caller-supplied subject identity.");

  const consentStatus = await invoke("learning-record-consent", user, { action: "status" });
  assertHttp(consentStatus, 200, "Consent status");
  assert.equal(consentStatus.data?.eligibility_verified, false,
    "A synthetic account with empty app_metadata must not be treated as eligible.");
  assert.equal(consentStatus.data?.consent_available, false,
    "Consent must remain unavailable for an ineligible test identity.");
  assert.equal(consentStatus.data?.enabled, false);
  console.log("PASS: consent status is ineligible, unavailable and disabled.");

  for (const action of ["summary", "review_queue", "export"]) {
    const recordRead = await invoke("learning-record", user, { action });
    assertHttp(recordRead, 403, "Ineligible learning-record " + action);
    assert.equal(recordRead.data?.code, "LEARNING_RECORD_NOT_ELIGIBLE");
    console.log("PASS: learning-record " + action + " remains blocked for an ineligible synthetic account.");
  }

  const deleteGuard = await invoke("learning-record", user, {
    action: "delete_record",
    confirmed: false,
  });
  assertHttp(deleteGuard, 400, "Learning-record deletion confirmation guard");
  assert.equal(deleteGuard.data?.code, "DELETE_CONFIRMATION_REQUIRED");
  console.log("PASS: learning-record deletion does not start without explicit confirmation.");

  const grantKey = randomUUID();
  const grantAttempt = await invoke("learning-record-consent", user, {
    action: "grant",
    confirmed: true,
    policy_version: "1.0.0",
    notice_sha256: "a".repeat(64),
  }, grantKey);
  assert.ok([400, 403, 503].includes(grantAttempt.response.status),
    "Consent grant must fail closed for an ineligible synthetic account.");
  assert.notEqual(grantAttempt.data?.enabled, true);
  assert.ok(
    ["CONSENT_ENROLLMENT_DISABLED", "ELIGIBILITY_NOT_VERIFIED", "CONSENT_NOTICE_NOT_CONFIGURED",
      "CONSENT_CONFIRMATION_REQUIRED"].includes(grantAttempt.data?.code),
    "Consent grant returned an unexpected response: " + JSON.stringify(grantAttempt.data),
  );
  console.log("PASS: consent grant cannot activate collection for an ineligible synthetic account.");

  const withdrawalAttempt = await invoke("learning-record-consent", user, {
    action: "withdraw",
  }, randomUUID());
  assertHttp(withdrawalAttempt, 200, "Withdrawal with no prior grant");
  assert.equal(withdrawalAttempt.data?.enabled, false);
  assert.equal(withdrawalAttempt.data?.already_withdrawn, true);
  console.log("PASS: withdrawal without a prior grant is a safe no-op.");

  const disclosureNotice = await invoke("learning-evidence-disclosure", user, {
    action: "notice",
    tenant_ref: tenantRef,
  });
  assertHttp(disclosureNotice, 404, "Notice for unseeded tenant");
  assert.equal(disclosureNotice.data?.notice, null);
  console.log("PASS: no approved disclosure notice is released for an unseeded tenant.");

  const disclosureStatus = await invoke("learning-evidence-disclosure", user, {
    action: "status",
    tenant_ref: tenantRef,
  });
  assertHttp(disclosureStatus, 200, "Disclosure status");
  console.log("PASS: authenticated disclosure status lookup completed.");

  const prepare = await invoke("learning-evidence-disclosure", user, {
    action: "prepare",
    tenant_ref: tenantRef,
    event_id: randomUUID(),
  });
  assertHttp(prepare, 200, "Evidence disclosure preflight");
  assert.equal(prepare.data?.status, "held");
  assert.equal(prepare.data?.event, null);
  assert.ok(prepare.data?.reasonCodes?.includes("collection_consent_or_eligibility_not_current"));
  console.log("PASS: disclosure preflight holds evidence when consent/eligibility is absent.");

  const forgedDisclosureSubject = await invoke("learning-evidence-disclosure", user, {
    action: "status",
    tenant_ref: tenantRef,
    user_id: otherUser.id,
  });
  assertHttp(forgedDisclosureSubject, 400, "Caller-supplied disclosure subject");
  assert.equal(forgedDisclosureSubject.data?.code, "INVALID_REQUEST_FIELDS");
  console.log("PASS: disclosure endpoint rejects caller-supplied subject identity.");

  const assignedEvidence = await invoke("tenant-learning-evidence", user, {
    action: "list",
    tenant_ref: tenantRef,
    learner_ref: learnerRef,
    limit: 10,
  });
  assertHttp(assignedEvidence, 404, "Unassigned learner evidence");
  assert.equal(assignedEvidence.data?.code, "LEARNER_NOT_ACCESSIBLE");
  console.log("PASS: unassigned synthetic learner evidence is inaccessible.");

  const crossTenantEvidence = await invoke("tenant-learning-evidence", otherUser, {
    action: "list",
    tenant_ref: tenantRef,
    learner_ref: learnerRef,
    limit: 10,
  });
  assertHttp(crossTenantEvidence, 404, "Cross-identity assigned learner evidence");
  assert.equal(crossTenantEvidence.data?.code, "LEARNER_NOT_ACCESSIBLE");
  console.log("PASS: second identity cannot read evidence from the first identity's unseeded tenant scope.");
}

async function seedAcceptanceOperator(user, role) {
  const seeded = await request("/rest/v1/rpc/acceptance_seed_synthetic_operator_v1", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ p_user_id: user.id, p_role: role }),
  });
  assertHttp(seeded, 200, "Service-only synthetic acceptance operator seed");
  assert.equal(seeded.data?.ok, true);
  console.log("PASS: reserved synthetic " + role + " operator seeded through the acceptance-only service-role fixture.");
}

async function testOwnerScopedExportSnapshot(user) {
  const snapshot = await request("/rest/v1/rpc/account_export_snapshot_v2", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ p_user_id: user.id }),
  });
  assertHttp(snapshot, 200, "Acceptance owner-scoped account export snapshot v2");
  assert.equal(snapshot.data?.snapshot?.owner_subject, user.id,
    "The export snapshot must be bound to the synthetic Auth identity.");
  assert.equal(snapshot.data?.snapshot?.consistency, "postgres_stable_function_statement_snapshot",
    "The export snapshot must report its stable database statement snapshot.");
  assert.ok(Number.isFinite(Date.parse(snapshot.data?.snapshot?.captured_at)),
    "The export snapshot must include a valid capture timestamp.");

  const sources = snapshot.data?.sources;
  assert.ok(sources && typeof sources === "object", "The export snapshot source map is required.");
  for (const [sourceId, collection] of [
    ["profile", "records"],
    ["cloud_workspace", "records"],
    ["saved_resource_metadata", "records"],
    ["ask_usage", "records"],
    ["entitlements", "records"],
    ["paypal_subscription_metadata", "records"],
    ["institutional_access_request", "records"],
    ["provider_directory_submission", "records"],
    ["tenant_relationships", "principals"],
    ["tenant_relationships", "role_grants"],
    ["tenant_relationships", "learner_relationships"],
    ["learning_evidence_and_consent", "evidence_events"],
    ["learning_evidence_and_consent", "consent_events"],
    ["learning_evidence_and_consent", "assessment_sessions"],
    ["learning_evidence_and_consent", "disclosure_events"],
    ["learning_evidence_and_consent", "identity_refs"],
    ["learning_evidence_and_consent", "tenant_projection_refs"],
    ["learning_evidence_and_consent", "tutor_policy_provenance"],
  ]) {
    assert.ok(Array.isArray(sources[sourceId]?.[collection]),
      "Missing export snapshot collection: " + sourceId + "." + collection);
  }
  console.log("PASS: hosted account_export_snapshot_v2 returned a stable, verified-owner receipt and all mapped GEA source collections.");
  console.log("SCOPE: read-only synthetic account snapshot only; no learner evidence, consent or disclosure records were created.");
}

async function testEligibleButCollectionDisabled(user) {
  const status = await invoke("learning-record-consent", user, { action: "status" });
  assertHttp(status, 200, "Server-verified synthetic learner consent status");
  assert.equal(status.data?.eligibility_verified, true,
    "A service-created synthetic test identity with complete server-side eligibility metadata must pass only the eligibility check.");
  assert.equal(status.data?.enabled, false,
    "Eligibility alone must never imply collection consent.");
  assert.equal(status.data?.consent_available, false,
    "The acceptance project must keep the consent workflow unavailable while collection remains disabled.");
  assert.equal(status.data?.consent_notice_text, undefined,
    "An unavailable consent flow must not expose a grantable notice.");
  console.log("PASS: server-verified synthetic eligibility is recognized separately from disabled collection consent.");

  const grant = await invoke("learning-record-consent", user, {
    action: "grant",
    confirmed: true,
    policy_version: "r42-learning-record-v1",
    notice_sha256: "a".repeat(64),
  }, randomUUID());
  assertHttp(grant, 503, "Consent grant while acceptance collection is disabled");
  assert.equal(grant.data?.code, "CONSENT_ENROLLMENT_DISABLED",
    "A server-eligible synthetic account must still be unable to grant consent when the acceptance workflow flag is off.");
  assert.notEqual(grant.data?.enabled, true);
  assert.notEqual(grant.data?.consent_recorded, true);
  console.log("PASS: learner consent grant remains administratively disabled even for a server-eligible test identity.");
}

async function testPositiveTenantAuthority(learner, outsider) {
  const provisioner = await createSyntheticUser("provisioner", { operatorRole: "provisioner" });
  const verifier = await createSyntheticUser("verifier", { operatorRole: "verifier" });
  await seedAcceptanceOperator(provisioner, "provisioner");
  await seedAcceptanceOperator(verifier, "verifier");

  const provisionBody = {
    action: "provision_tenant",
    tenant_type: "school",
    display_name: "Synthetic Acceptance - " + randomUUID(),
    jurisdiction: "US-CA",
    policy_version: "1.0.0",
    idempotency_key: randomUUID(),
  };
  const provisioned = await invoke("tenant-authority", provisioner, provisionBody);
  assertHttp(provisioned, 201, "Hosted synthetic tenant provision");
  assert.equal(provisioned.data?.ok, true);
  assert.equal(provisioned.data?.status, "pending_verification");
  assert.ok(typeof provisioned.data?.tenant_ref === "string");
  syntheticTenantRef = provisioned.data.tenant_ref;

  const replay = await invoke("tenant-authority", provisioner, provisionBody);
  assertHttp(replay, 201, "Hosted tenant provisioning idempotent replay");
  assert.equal(replay.data?.tenant_ref, syntheticTenantRef);
  assert.equal(replay.data?.replayed, true);
  console.log("PASS: hosted synthetic tenant provision and idempotent replay.");

  const selfVerification = await invoke("tenant-authority", provisioner, {
    action: "verify_tenant",
    tenant_ref: syntheticTenantRef,
    verification_method: "manual_review",
    verification_ref: "verification:acceptance-self-check",
  });
  assertHttp(selfVerification, 403, "Hosted dual-control self-verification guard");
  assert.equal(selfVerification.data?.reason_code, "dual_control_required");

  const verified = await invoke("tenant-authority", verifier, {
    action: "verify_tenant",
    tenant_ref: syntheticTenantRef,
    verification_method: "manual_review",
    verification_ref: "verification:acceptance-independent-review",
  });
  assertHttp(verified, 200, "Hosted independent tenant verification");
  assert.equal(verified.data?.ok, true);
  assert.equal(verified.data?.status, "active");
  console.log("PASS: hosted tenant requires independent dual-control verification.");

  const classRef = "class:acceptance-grade-5-a";
  const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const grantBody = {
    action: "issue_role_grant",
    target_user_id: learner.id,
    tenant_ref: syntheticTenantRef,
    role_key: "educator",
    scope_type: "class",
    resource_refs: [classRef],
    capabilities: ["class.roster.read.assigned", "learning.work.review.assigned"],
    verification_ref: "verification:acceptance-educator-assignment",
    idempotency_key: randomUUID(),
    expires_at: expiry,
  };
  const issued = await invoke("tenant-authority", verifier, grantBody);
  assertHttp(issued, 201, "Hosted scoped educator grant");
  assert.equal(issued.data?.ok, true);
  assert.equal(issued.data?.status, "active");
  assert.ok(issued.data?.grant_id);
  assert.ok(issued.data?.principal_ref?.startsWith("principal:"));
  assert.equal(JSON.stringify(issued.data).includes(learner.id), false,
    "Grant response must not disclose raw Auth UUID.");
  const grantId = issued.data.grant_id;

  const grantReplay = await invoke("tenant-authority", verifier, grantBody);
  assertHttp(grantReplay, 201, "Hosted role grant idempotent replay");
  assert.equal(grantReplay.data?.grant_id, grantId);
  assert.equal(grantReplay.data?.replayed, true);

  const allowed = await invoke("tenant-authority", learner, {
    action: "authorize",
    tenant_ref: syntheticTenantRef,
    capability: "class.roster.read.assigned",
    scope_type: "class",
    resource_ref: classRef,
  });
  assertHttp(allowed, 200, "Hosted in-scope capability authorization");
  assert.equal(allowed.data?.allowed, true);
  assert.equal(allowed.data?.role_key, "educator");

  const outOfScope = await invoke("tenant-authority", learner, {
    action: "authorize",
    tenant_ref: syntheticTenantRef,
    capability: "class.roster.read.assigned",
    scope_type: "class",
    resource_ref: "class:acceptance-other-class",
  });
  assertHttp(outOfScope, 200, "Hosted out-of-scope capability denial");
  assert.equal(outOfScope.data?.allowed, false);
  assert.equal(outOfScope.data?.reason_code, "capability_not_granted");

  const unmapped = await invoke("tenant-authority", outsider, {
    action: "authorize",
    tenant_ref: syntheticTenantRef,
    capability: "class.roster.read.assigned",
    scope_type: "class",
    resource_ref: classRef,
  });
  assertHttp(unmapped, 200, "Hosted unmapped-principal denial");
  assert.equal(unmapped.data?.allowed, false);
  assert.equal(unmapped.data?.reason_code, "principal_not_active");

  const invalidCapabilities = await invoke("tenant-authority", verifier, {
    ...grantBody,
    role_key: "learner",
    capabilities: ["learning.work.review.assigned"],
    idempotency_key: randomUUID(),
  });
  assertHttp(invalidCapabilities, 409, "Hosted role/capability mismatch");

  const revoked = await invoke("tenant-authority", verifier, {
    action: "revoke_role_grant",
    tenant_ref: syntheticTenantRef,
    grant_id: grantId,
  });
  assertHttp(revoked, 200, "Hosted educator grant revocation");
  assert.equal(revoked.data?.ok, true);
  assert.equal(revoked.data?.status, "revoked");

  const afterRevocation = await invoke("tenant-authority", learner, {
    action: "authorize",
    tenant_ref: syntheticTenantRef,
    capability: "class.roster.read.assigned",
    scope_type: "class",
    resource_ref: classRef,
  });
  assertHttp(afterRevocation, 200, "Hosted revoked-grant authorization denial");
  assert.equal(afterRevocation.data?.allowed, false);
  assert.equal(afterRevocation.data?.reason_code, "capability_not_granted");
  console.log("PASS: hosted scoped educator grant, exact-scope authorization, out-of-scope/unmapped denial, capability mismatch rejection and revocation.");
}

async function cleanupSyntheticTenant() {
  if (!syntheticTenantRef) return;
  try {
    const cleaned = await request("/rest/v1/rpc/acceptance_cleanup_synthetic_tenant_v1", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ p_tenant_ref: syntheticTenantRef }),
    });
    assertHttp(cleaned, 200, "Synthetic acceptance tenant operational-row cleanup");
    assert.equal(cleaned.data?.ok, true);
    assert.equal(cleaned.data?.deleted_tenants, 1);
    console.log("PASS: hosted synthetic tenant and role grants removed; append-only authority audit retained.");
    syntheticTenantRef = null;
  } catch (error) {
    cleanupFailed = true;
    console.error("CLEANUP FAILURE for synthetic acceptance tenant: " + (error?.message || String(error)));
  }
}

async function cleanup() {
  await cleanupSyntheticTenant();
  for (const user of users) {
    try {
      const removed = await request("/auth/v1/admin/users/" + encodeURIComponent(user.id), {
        method: "DELETE",
        headers: adminHeaders(),
      });
      assert.ok([200, 204, 404].includes(removed.response.status),
        "Synthetic Auth user cleanup returned HTTP " + removed.response.status + ".");
      const verify = await request("/auth/v1/admin/users/" + encodeURIComponent(user.id), {
        headers: adminHeaders(),
      });
      assertHttp(verify, 404, "Synthetic Auth user absence after cleanup");
      console.log("PASS: synthetic Auth identity deleted and independently verified absent.");
    } catch (error) {
      cleanupFailed = true;
      console.error("CLEANUP FAILURE for synthetic acceptance identity " + user.id + ": "
        + (error?.message || String(error)));
    }
  }
}

try {
  console.log("Target locked: Einsteinminds-R42-Acceptance (" + TARGET_REF + ").");
  await verifyAdminCredential();
  await testMissingJwt();
  const learner = await createSyntheticUser("learner");
  const secondLearner = await createSyntheticUser("second-learner");
  console.log("PASS: two temporary unprivileged Auth identities received valid JWTs.");
  await testOwnerScopedExportSnapshot(learner);
  await testUser(learner, secondLearner, "learner");
  await testUser(secondLearner, learner, "second learner");
  const eligibleLearner = await createSyntheticUser("eligible-learner", { eligibilityFixture: true });
  await testEligibleButCollectionDisabled(eligibleLearner);
  await testPositiveTenantAuthority(learner, secondLearner);
} catch (error) {
  primaryFailure = error;
} finally {
  await cleanup();
}

if (cleanupFailed) {
  console.error("RESULT: FAIL — at least one synthetic Auth identity could not be confirmed deleted.");
  process.exitCode = 2;
} else if (primaryFailure) {
  console.error("ACCEPTANCE HTTP TEST FAILED: " + (primaryFailure?.message || String(primaryFailure)));
  if (users.length) console.log("Cleanup independently verified for all created synthetic identities.");
  process.exitCode = 1;
} else if (users.length === 5 && !syntheticTenantRef) {
  console.log("RESULT: PASS — hosted GEA deny-by-default, server-verified eligibility separation, disabled-consent boundary and positive tenant-authority journeys verified.");
  console.log("CLEANUP: all five synthetic Auth identities were independently verified absent; the synthetic tenant and role grants were removed.");
  console.log("SCOPE: append-only authority audit events remain; no consent, learner-evidence, disclosure or collection flags were enabled.");
} else {
  console.error("RESULT: INCOMPLETE — expected three synthetic learner identities and two synthetic operator identities, with tenant cleanup, were not all verified.");
  process.exitCode = 1;
}
