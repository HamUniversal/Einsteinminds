#!/usr/bin/env node
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const TARGET_REF = "vtxgzbpywzfsxuqrbcfn";
const baseUrl = process.env.SUPABASE_ACCEPTANCE_URL || "";
const anonKey = process.env.SUPABASE_ACCEPTANCE_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY || "";

assert.ok(baseUrl && anonKey && serviceKey,
  "Missing dedicated Acceptance credentials.");
const parsed = new URL(baseUrl);
assert.equal(parsed.protocol, "https:", "Refusing non-HTTPS Supabase URL.");
assert.equal(parsed.hostname, TARGET_REF + ".supabase.co",
  "SAFETY STOP: hosted Tutor smoke is locked to Einsteinminds-R42-Acceptance.");

const isSecretApiKey = serviceKey.startsWith("sb_secret_");
assert.ok(isSecretApiKey || serviceKey.split(".").length === 3,
  "Expected a Supabase secret API key or legacy service_role JWT.");
if (!isSecretApiKey) {
  let claims;
  try {
    claims = JSON.parse(Buffer.from(serviceKey.split(".")[1], "base64url").toString("utf8"));
  } catch {
    throw new Error("Acceptance admin credential is not a valid JWT.");
  }
  assert.equal(claims.ref, TARGET_REF, "SAFETY STOP: admin credential belongs to another project.");
  assert.equal(claims.role, "service_role", "Acceptance admin credential is not service_role.");
}
assert.notEqual(anonKey, serviceKey, "Public and admin credentials must be distinct.");

const apiBase = parsed.origin;
const tutorSlug = "agent-tutor-curriculum-preview-staging";
let createdId = null;
let cleanupFailed = false;
let primaryFailure = null;

async function request(path, options = {}) {
  const response = await fetch(apiBase + path, {
    ...options,
    signal: AbortSignal.timeout(25000),
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; }
  catch { data = { raw: raw.slice(0, 300) }; }
  return { response, data };
}

function publicHeaders(token = null) {
  return {
    apikey: anonKey,
    ...(token ? { Authorization: "Bearer " + token } : {}),
    "Content-Type": "application/json",
    Origin: "https://einsteinminds.com",
  };
}

function adminHeaders() {
  if (isSecretApiKey) {
    return { apikey: serviceKey, "Content-Type": "application/json" };
  }
  return publicHeaders(serviceKey);
}

async function invoke(token, body) {
  return request("/functions/v1/" + tutorSlug, {
    method: "POST",
    headers: publicHeaders(token),
    body: JSON.stringify(body),
  });
}

try {
  console.log("Target locked: Einsteinminds-R42-Acceptance (" + TARGET_REF + ").");

  const missingJwt = await invoke(null, {
    prompt: "Acceptance Tutor authentication guard smoke.",
    mode: "teach",
  });
  assert.equal(missingJwt.response.status, 401,
    "Tutor endpoint must reject requests without a user JWT.");
  console.log("PASS: Tutor endpoint rejects a missing user JWT (401).");

  const nonce = randomUUID();
  const email = "r42-gea-acceptance-learner-" + nonce + "@example.test";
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
    "Synthetic Tutor test identity creation failed with HTTP " + created.response.status + ": " + JSON.stringify(created.data) + ".");
  createdId = created.data?.id;
  assert.ok(createdId, "Auth Admin did not return the synthetic user ID.");

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(signedIn.response.status, 200, "Synthetic Tutor identity could not sign in.");
  const learnerJwt = signedIn.data?.access_token;
  assert.ok(learnerJwt, "Auth did not issue a learner JWT.");
  console.log("PASS: temporary synthetic learner received a valid JWT.");

  const unsupportedSystem = await invoke(learnerJwt, {
    prompt: "Validate the fail-closed curriculum system selection.",
    mode: "teach",
    intent: "hint",
    curriculum_selection: {
      systemCode: "ZZZ",
      subjectArea: "mathematics",
      gradeLevel: "Primary 4",
      teachingLanguage: "en",
    },
  });
  assert.equal(unsupportedSystem.response.status, 400,
    "Unsupported curriculum system expected HTTP 400; got HTTP " + unsupportedSystem.response.status + ": " + JSON.stringify(unsupportedSystem.data) + ".");
  assert.equal(unsupportedSystem.data?.code, "UNSUPPORTED_CURRICULUM_SYSTEM");
  console.log("PASS: authenticated Tutor rejects an unregistered curriculum system (400).");

  const unsupportedSubject = await invoke(learnerJwt, {
    prompt: "Validate the fail-closed curriculum subject selection.",
    mode: "teach",
    intent: "hint",
    curriculum_selection: {
      systemCode: "US",
      subjectArea: "biology",
      gradeLevel: "Grade 4",
      teachingLanguage: "en",
    },
  });
  assert.equal(unsupportedSubject.response.status, 422,
    "Unsupported curriculum subject must fail closed before MCP or provider calls.");
  assert.equal(unsupportedSubject.data?.code, "CURRICULUM_SUBJECT_NOT_READY");
  console.log("PASS: authenticated Tutor rejects an unsupported curriculum subject (422).");
  console.log("SCOPE: guard-path checks only; no learner evidence, consent or AI provider calls.");
} catch (error) {
  primaryFailure = error;
} finally {
  if (createdId) {
    try {
      const removed = await request("/auth/v1/admin/users/" + encodeURIComponent(createdId), {
        method: "DELETE",
        headers: adminHeaders(),
      });
      assert.ok([200, 204, 404].includes(removed.response.status),
        "Synthetic Tutor identity deletion returned HTTP " + removed.response.status + ".");
      const verified = await request("/auth/v1/admin/users/" + encodeURIComponent(createdId), {
        headers: adminHeaders(),
      });
      assert.equal(verified.response.status, 404,
        "Synthetic Tutor identity still exists after deletion.");
      console.log("PASS: synthetic Tutor identity deleted and independently verified absent.");
    } catch (error) {
      cleanupFailed = true;
      console.error("CLEANUP FAILURE for synthetic Tutor Acceptance identity " + createdId + ": "
        + (error?.message || String(error)));
    }
  }
}

if (cleanupFailed) {
  console.error("RESULT: FAIL — synthetic Tutor identity deletion could not be confirmed.");
  process.exitCode = 2;
} else if (primaryFailure) {
  console.error("HOSTED TUTOR ACCEPTANCE FAILED: " + (primaryFailure?.message || String(primaryFailure)));
  process.exitCode = 1;
} else {
  console.log("RESULT: PASS — authenticated Tutor guard paths and synthetic cleanup verified.");
}
