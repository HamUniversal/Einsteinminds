#!/usr/bin/env node
/**
 * Read-only GEA export snapshot smoke for the isolated Acceptance project.
 *
 * Creates one disposable synthetic Auth identity, reads the service-only
 * account_export_snapshot_v2 RPC for that exact subject, then deletes and
 * verifies removal of the identity. It never provisions tenants/operators,
 * writes consent/evidence/learning rows, invokes providers, or touches prod.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const TARGET_REF = "vtxgzbpywzfsxuqrbcfn";
const baseUrl = process.env.SUPABASE_ACCEPTANCE_URL || "";
const anonKey = process.env.SUPABASE_ACCEPTANCE_ANON_KEY || "";
const serviceKey = process.env.SUPABASE_ACCEPTANCE_SERVICE_ROLE_KEY || "";

assert.ok(baseUrl && anonKey && serviceKey,
  "Missing dedicated Acceptance credentials; no Auth user was created.");

const parsed = new URL(baseUrl);
assert.equal(parsed.protocol, "https:", "Refusing non-HTTPS Supabase URL.");
assert.equal(parsed.hostname, TARGET_REF + ".supabase.co",
  "SAFETY STOP: this test is locked to Einsteinminds-R42-Acceptance.");

const isSecretApiKey = serviceKey.startsWith("sb_secret_");
assert.ok(isSecretApiKey || serviceKey.split(".").length === 3,
  "Expected a Supabase secret API key or legacy service-role JWT.");
if (!isSecretApiKey) {
  let claims;
  try {
    claims = JSON.parse(Buffer.from(serviceKey.split(".")[1], "base64url").toString("utf8"));
  } catch {
    throw new Error("Acceptance admin credential is not a valid JWT.");
  }
  assert.equal(claims.ref, TARGET_REF, "SAFETY STOP: admin credential project mismatch.");
  assert.equal(claims.role, "service_role", "Acceptance credential is not service_role.");
}
assert.notEqual(anonKey, serviceKey, "Public and admin credentials must be distinct.");

const apiBase = parsed.origin;
const adminHeaders = () => isSecretApiKey
  ? { apikey: serviceKey, "Content-Type": "application/json" }
  : { apikey: anonKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };

async function request(pathname, options = {}) {
  const response = await fetch(apiBase + pathname, {
    ...options,
    signal: AbortSignal.timeout(30000),
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw: raw.slice(0, 200) }; }
  return { response, data };
}

function assertHttp(result, status, label) {
  assert.equal(result.response.status, status,
    label + " expected HTTP " + status + ", received " + result.response.status);
}

async function verifyAdminCredential() {
  const probe = await request(
    "/auth/v1/admin/users/00000000-0000-4000-8000-000000000000",
    { headers: adminHeaders() },
  );
  assertHttp(probe, 404, "Acceptance Auth Admin credential preflight");
}

async function createSyntheticUser() {
  const email = "gea-export-snapshot-" + randomUUID() + "@example.test";
  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      email_confirm: true,
      app_metadata: { r42_gea_export_snapshot_test: true },
      user_metadata: {},
    }),
  });
  assert.ok([200, 201].includes(created.response.status),
    "Disposable Acceptance Auth identity creation failed with HTTP " + created.response.status);
  assert.ok(typeof created.data?.id === "string" && created.data.id,
    "Auth Admin did not return a synthetic subject.");
  return created.data.id;
}

async function readSnapshot(userId) {
  const result = await request("/rest/v1/rpc/account_export_snapshot_v2", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ p_user_id: userId }),
  });
  assertHttp(result, 200, "Acceptance owner-scoped account_export_snapshot_v2");
  const snapshot = result.data?.snapshot;
  const sources = result.data?.sources;
  assert.equal(snapshot?.owner_subject, userId, "Snapshot subject does not match synthetic Auth identity.");
  assert.equal(snapshot?.consistency, "postgres_stable_function_statement_snapshot",
    "Snapshot consistency is not the required stable statement snapshot.");
  assert.ok(Number.isFinite(Date.parse(snapshot?.captured_at)), "Snapshot timestamp is missing or invalid.");

  const expected = {
    tenant_relationships: ["principals", "role_grants", "learner_relationships"],
    learning_evidence_and_consent: [
      "evidence_events", "consent_events", "assessment_sessions", "disclosure_events",
      "identity_refs", "tenant_projection_refs", "tutor_policy_provenance",
    ],
  };
  const counts = {};
  for (const [sourceId, collections] of Object.entries(expected)) {
    assert.ok(sources?.[sourceId] && typeof sources[sourceId] === "object",
      "Missing GEA export source: " + sourceId);
    counts[sourceId] = {};
    for (const collection of collections) {
      const rows = sources[sourceId][collection];
      assert.ok(Array.isArray(rows), "Missing GEA export collection: " + sourceId + "." + collection);
      assert.equal(rows.length, 0, "A fresh synthetic identity unexpectedly has GEA rows.");
      counts[sourceId][collection] = rows.length;
    }
  }
  return counts;
}

async function deleteSyntheticUser(userId) {
  const removed = await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
    method: "DELETE",
    headers: adminHeaders(),
  });
  assert.ok([200, 204].includes(removed.response.status),
    "Synthetic Auth cleanup failed with HTTP " + removed.response.status);

  const gone = await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
    headers: adminHeaders(),
  });
  assertHttp(gone, 404, "Synthetic Auth cleanup read-back");
}

let syntheticUserId = null;
let primaryFailure = null;
try {
  await verifyAdminCredential();
  syntheticUserId = await createSyntheticUser();
  const counts = await readSnapshot(syntheticUserId);
  console.log("PASS: Acceptance snapshot subject is bound to the disposable synthetic Auth identity.");
  console.log("PASS: stable statement snapshot metadata and all 10 GEA export arrays.");
  console.log("PASS: fresh synthetic identity returned zero tenant/evidence/consent rows.");
  console.log("SCOPE: no tenant/operator/learner/consent/evidence/closure rows were written.");
  console.log("COUNTS: " + JSON.stringify(counts));
} catch (error) {
  primaryFailure = error;
} finally {
  if (syntheticUserId) {
    try {
      await deleteSyntheticUser(syntheticUserId);
      console.log("PASS: disposable synthetic Auth identity deleted and absence verified.");
    } catch (cleanupError) {
      primaryFailure ??= cleanupError;
    }
  }
}
if (primaryFailure) throw primaryFailure;
