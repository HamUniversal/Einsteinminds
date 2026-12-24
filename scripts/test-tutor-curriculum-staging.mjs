#!/usr/bin/env node
/**
 * Live, staging-only Tutor smoke test. Node built-ins only; no npm install.
 * Required GitHub Actions secrets:
 *   SUPABASE_STAGING_URL
 *   SUPABASE_STAGING_ANON_KEY
 *   SUPABASE_STAGING_SERVICE_ROLE_KEY
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const TARGET_REF = "ndbqwonnbxhrcgzhnulb";
const baseUrl = process.env.SUPABASE_STAGING_URL || "";
const anonKey = process.env.SUPABASE_STAGING_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_STAGING_SERVICE_ROLE_KEY || "";

assert.ok(baseUrl && anonKey && serviceKey,
  "Missing dedicated staging credentials. Set the three SUPABASE_STAGING_* secrets.");
const parsed = new URL(baseUrl);
assert.equal(parsed.protocol, "https:", "Refusing non-HTTPS Supabase URL.");
assert.equal(parsed.hostname, TARGET_REF + ".supabase.co",
  "SAFETY STOP: this script only permits the isolated Einsteinminds-R42-Staging project.");

const jwtParts = serviceKey.split(".");
assert.equal(jwtParts.length, 3, "Expected a staging service-role JWT.");
let claims;
try { claims = JSON.parse(Buffer.from(jwtParts[1], "base64url").toString("utf8")); }
catch { throw new Error("Staging service-role key is not a valid JWT."); }
assert.equal(claims.ref, TARGET_REF, "SAFETY STOP: service-role key project does not match staging.");
assert.equal(claims.role, "service_role", "Admin credential is not a service_role JWT.");

const apiBase = "https://" + TARGET_REF + ".supabase.co";
const tutorSlug = "agent-tutor-curriculum-preview-staging";
let createdId = null;
let deleted = false;
let primaryFailure = null;

async function request(path, options = {}) {
  const response = await fetch(apiBase + path, { ...options, signal: AbortSignal.timeout(90000) });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw: raw.slice(0, 300) }; }
  return { response, data };
}
function headers(token = anonKey) {
  return { apikey: anonKey, Authorization: "Bearer " + token, "Content-Type": "application/json" };
}
let provider429RetryUsed = false;
async function tutorTurn(token, prompt, curriculumSelection) {
  const send = () => request("/functions/v1/" + tutorSlug, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({
      prompt, mode: "teach", intent: "hint", time_zone: "UTC",
      curriculum_selection: curriculumSelection
    })
  });

  let result = await send();
  if (!provider429RetryUsed &&
      result.response.status === 429 &&
      result.data?.code === "AI_PROVIDER_ERROR" &&
      result.data?.provider_status === 429) {
    provider429RetryUsed = true;
    console.log("WAIT: AI provider returned HTTP 429; applying one 65-second cooldown before retry.");
    await new Promise((resolve) => setTimeout(resolve, 65_000));
    result = await send();
  }
  return result;
}

try {
  console.log("Target locked: Einsteinminds-R42-Staging (" + TARGET_REF + ").");

  const unauth = await request("/functions/v1/" + tutorSlug, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "staging auth guard", mode: "teach" })
  });
  assert.equal(unauth.response.status, 401, "Unauthenticated Tutor request must return 401.");
  // With verify_jwt=true, Supabase may reject the absent Authorization header at the gateway before this function runs.
  assert.ok(["AUTH_REQUIRED", "UNAUTHORIZED_NO_AUTH_HEADER"].includes(unauth.data?.code),
    "Unauthenticated Tutor request must return a recognized 401 auth rejection.");
  console.log("PASS: missing learner JWT rejected (401 " + unauth.data.code + ").");

  const nonce = randomUUID();
  const email = "staging-tutor-smoke-" + nonce + "@example.test";
  const password = "R42-Smoke-" + randomBytes(24).toString("hex") + "Aa1!";
  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: headers(serviceKey),
    body: JSON.stringify({ email, password, email_confirm: true })
  });
  assert.ok([200, 201].includes(created.response.status),
    "Synthetic staging Auth user creation failed (" + created.response.status + ").");
  createdId = created.data?.id;
  assert.ok(createdId, "Auth Admin did not return the synthetic user ID.");
  console.log("PASS: temporary synthetic learner created (no admin privileges).");

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  assert.equal(signedIn.response.status, 200, "Synthetic learner sign-in failed.");
  const learnerJwt = signedIn.data?.access_token;
  assert.ok(learnerJwt, "Auth did not issue a learner JWT.");
  console.log("PASS: temporary learner JWT issued.");

  // Live GEA fail-closed checks: no tenant or consent is seeded. All three
  // GEA routes must reject requests without a learner JWT before handler work.
  for (const slug of ["tenant-authority", "learning-evidence-disclosure", "tenant-learning-evidence"]) {
    const unauthenticated = await request("/functions/v1/" + slug, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status" })
    });
    assert.equal(unauthenticated.response.status, 401,
      slug + " must reject a missing JWT (got " + unauthenticated.response.status + ").");
    assert.ok(["AUTH_REQUIRED", "UNAUTHORIZED_NO_AUTH_HEADER"].includes(unauthenticated.data?.code),
      slug + " must return a recognized 401 auth rejection.");
    console.log("PASS: " + slug + " rejects a missing learner JWT (401).");
  }

  // The synthetic learner has no eligibility or consent and the tenant
  // reference is deliberately unseeded. These are read-only service calls.
  const unseededTenantRef = "staging-no-tenant-" + nonce;
  const disclosureNotice = await request("/functions/v1/learning-evidence-disclosure", {
    method: "POST",
    headers: headers(learnerJwt),
    body: JSON.stringify({ action: "notice", tenant_ref: unseededTenantRef })
  });
  assert.equal(disclosureNotice.response.status, 404,
    "An unverified/unseeded tenant must not receive an approved disclosure notice.");
  assert.equal(disclosureNotice.data?.reason_code, "no_approved_disclosure_notice");
  console.log("PASS: no approved disclosure notice is returned for an unseeded tenant (404).");

  const disclosureStatus = await request("/functions/v1/learning-evidence-disclosure", {
    method: "POST",
    headers: headers(learnerJwt),
    body: JSON.stringify({ action: "status", tenant_ref: unseededTenantRef })
  });
  assert.equal(disclosureStatus.response.status, 200,
    "Disclosure status lookup must return a bounded empty status.");
  assert.equal(disclosureStatus.data?.disclosure?.decision, "none");
  console.log("PASS: unseeded tenant disclosure status remains none.");

  const heldProjection = await request("/functions/v1/learning-evidence-disclosure", {
    method: "POST",
    headers: headers(learnerJwt),
    body: JSON.stringify({
      action: "prepare",
      tenant_ref: unseededTenantRef,
      event_id: randomUUID()
    })
  });
  assert.equal(heldProjection.response.status, 200,
    "Evidence preflight should return a safe held response, not disclose.");
  assert.equal(heldProjection.data?.status, "held");
  assert.equal(heldProjection.data?.event, null);
  assert.ok(heldProjection.data?.reasonCodes?.includes("collection_consent_or_eligibility_not_current"));
  console.log("PASS: evidence preflight remains held without consent/eligibility; no event is projected.");

  const math = await tutorTurn(learnerJwt,
    "STAGING-SMOKE-SGP-P4: Teach one small fraction idea.",
    { systemCode: "SGP", subjectArea: "mathematics", gradeLevel: "Primary 4", teachingLanguage: "en" });
  assert.equal(math.response.status, 200, "Singapore Primary 4 Tutor call failed: " + JSON.stringify(math.data));
  assert.equal(math.data?.curriculum_context?.systemCode, "SGP");
  assert.equal(math.data?.curriculum_context?.subjectArea, "mathematics");
  assert.equal(math.data?.curriculum_context?.profileId, "singapore-primary-mathematics-p1-p6");
  assert.equal(math.data?.curriculum_context?.selectedGradeLevel, "Primary 4");
  assert.equal(math.data?.curriculum_context?.gradeAlignmentStatus, "candidate_only_unverified");
  console.log("PASS: Singapore Primary 4 Mathematics context returned.");

  const science = await tutorTurn(learnerJwt,
    "STAGING-SMOKE-US-SCIENCE-G4: Explain energy and moving objects.",
    { systemCode: "US", subjectArea: "science", gradeLevel: "Grade 4",
      profileId: "us-ngss-science-reference", teachingLanguage: "en" });
  assert.equal(science.response.status, 200, "US Grade 4 Science Tutor call failed: " + JSON.stringify(science.data));
  assert.equal(science.data?.curriculum_context?.systemCode, "US");
  assert.equal(science.data?.curriculum_context?.profileId, "us-ngss-science-reference");
  assert.equal(science.data?.curriculum_context?.subjectArea, "science");
  assert.equal(science.data?.curriculum_context?.selectedGradeLevel, "Grade 4");
  assert.equal(science.data?.curriculum_context?.progressionCount, 1);
  assert.equal(science.data?.curriculum_context?.gradeAlignmentStatus, "candidate_only_unverified");
  console.log("PASS: United States Grade 4 Science context returned.");

  const english = await tutorTurn(learnerJwt,
    "STAGING-SMOKE-US-ENGLISH-G2: Help me understand an unfamiliar word.",
    { systemCode: "US", subjectArea: "english", gradeLevel: "Grade 2",
      profileId: "us-common-core-ela-reference", teachingLanguage: "en" });
  assert.equal(english.response.status, 200, "US Grade 2 English Tutor call failed: " + JSON.stringify(english.data));
  assert.equal(english.data?.curriculum_context?.systemCode, "US");
  assert.equal(english.data?.curriculum_context?.profileId, "us-common-core-ela-reference");
  assert.equal(english.data?.curriculum_context?.subjectArea, "english");
  assert.equal(english.data?.curriculum_context?.selectedGradeLevel, "Grade 2");
  assert.equal(english.data?.curriculum_context?.progressionCount, 1);
  assert.equal(english.data?.curriculum_context?.gradeAlignmentStatus, "candidate_only_unverified");
  console.log("PASS: United States Grade 2 English context returned.");

  const unsupported = await tutorTurn(learnerJwt,
    "STAGING-SMOKE-UNSUPPORTED: Teach biology.",
    { systemCode: "US", subjectArea: "biology", gradeLevel: "Grade 4", teachingLanguage: "en" });
  assert.equal(unsupported.response.status, 422, "Unsupported subject must fail closed with 422.");
  assert.equal(unsupported.data?.code, "CURRICULUM_SUBJECT_NOT_READY");
  console.log("PASS: unsupported subject rejected (422 CURRICULUM_SUBJECT_NOT_READY).");
} catch (error) {
  primaryFailure = error;
} finally {
  if (createdId) {
    try {
      const removal = await request("/auth/v1/admin/users/" + encodeURIComponent(createdId), {
        method: "DELETE", headers: headers(serviceKey)
      });
      assert.ok([200, 204].includes(removal.response.status),
        "Synthetic test-user deletion returned " + removal.response.status + ".");
      const verify = await request("/auth/v1/admin/users/" + encodeURIComponent(createdId), {
        headers: headers(serviceKey)
      });
      assert.equal(verify.response.status, 404, "Synthetic learner still exists after deletion.");
      deleted = true;
      console.log("PASS: synthetic learner deleted; Auth Admin confirms 404.");
    } catch (error) {
      console.error("CLEANUP FAILURE: synthetic staging user may remain. Staging Auth user ID: " + createdId);
      console.error(error?.message || String(error));
      process.exitCode = 2;
    }
  }
}
if (primaryFailure) {
  console.error("STAGING SMOKE FAILED: " + (primaryFailure?.message || String(primaryFailure)));
  if (createdId && deleted) console.log("Cleanup independently verified.");
  process.exitCode = process.exitCode || 1;
} else if (deleted) {
  console.log("RESULT: PASS — hosted staging Tutor, three supported subjects, unsupported-subject guard, and synthetic-user cleanup all verified.");
} else {
  console.error("RESULT: INCOMPLETE — synthetic-user cleanup was not verified.");
  process.exitCode = process.exitCode || 2;
}
