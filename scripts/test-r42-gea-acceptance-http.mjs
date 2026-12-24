#!/usr/bin/env node
/**
 * Hosted, acceptance-only authenticated HTTP smoke test for five learner-record/GEA
 * Edge Functions. Creates only temporary unprivileged Auth users. It does not
 * provision tenants, grant consent, write learner evidence, or enable flags.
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
let primaryFailure = null;
let cleanupFailed = false;

async function request(pathname, options = {}) {
  const response = await fetch(apiBase + pathname, {
    ...options,
    signal: AbortSignal.timeout(25000),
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

async function createSyntheticUser(label) {
  const idempotency = randomUUID();
  const email = "r42-gea-acceptance-" + label + "-" + idempotency + "@example.test";
  const password = "R42-Acceptance-" + randomBytes(24).toString("hex") + "aA1!";
  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      app_metadata: {},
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

async function cleanup() {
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
  await testUser(learner, secondLearner, "learner");
  await testUser(secondLearner, learner, "second learner");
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
} else if (users.length === 2) {
  console.log("RESULT: PASS — authenticated GEA deny-by-default HTTP checks and synthetic Auth cleanup verified.");
  console.log("SCOPE: no tenant, consent, learner-evidence, disclosure or collection-flag records were created.");
} else {
  console.error("RESULT: INCOMPLETE — expected two synthetic identities were not exercised.");
  process.exitCode = 1;
}
