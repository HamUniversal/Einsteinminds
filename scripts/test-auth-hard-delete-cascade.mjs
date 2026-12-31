import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  ACCOUNT_CLOSURE_CATEGORY_KEYS_V2,
  createTombstoneEnvelopeV2,
} from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

const baseUrl = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const databaseUrl = process.env.SUPABASE_LOCAL_DATABASE_URL
  || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

for (const [name, value] of Object.entries({
  SUPABASE_LOCAL_URL: baseUrl,
  SUPABASE_LOCAL_ANON_KEY: anonKey,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: serviceKey,
  SUPABASE_LOCAL_DATABASE_URL: databaseUrl,
})) {
  assert.ok(value, name + " is required for the isolated Auth/replay integration test.");
}

const request = async (path, options) => {
  const response = await fetch(baseUrl + path, options);
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  return { status: response.status, data };
};

const adminHeaders = {
  apikey: serviceKey,
  Authorization: "Bearer " + serviceKey,
  "Content-Type": "application/json",
};

const sql = statement => execFileSync(
  "psql",
  [
    databaseUrl, "--no-psqlrc", "--quiet", "--set", "ON_ERROR_STOP=1",
    "--tuples-only", "--no-align", "--command", statement,
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
).trim();

const sqlAsServiceRole = statement =>
  sql("BEGIN; SET LOCAL ROLE service_role; " + statement + "; COMMIT;");

const safeUuid = value => {
  assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  return "'" + value + "'::uuid";
};

const opaqueRef = prefix => prefix + "_" + randomUUID().replaceAll("-", "");
const sha256 = value => createHash("sha256").update(value).digest("hex");

const counts = userId => {
  const id = safeUuid(userId);
  const idText = "'" + userId + "'";
  const raw = sql(
    "SELECT " +
    "(SELECT count(*) FROM auth.users WHERE id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.identities WHERE user_id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.sessions WHERE user_id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.refresh_tokens WHERE user_id = " + idText + ") || '|' || " +
    "(SELECT count(*) FROM auth.flow_state WHERE user_id = " + id + ") || '|' || " +
    "(SELECT count(*) FROM auth.refresh_tokens r LEFT JOIN auth.sessions s ON s.id = r.session_id " +
    " WHERE r.user_id = " + idText +
    " AND (r.session_id IS NULL OR s.id IS NULL OR s.user_id::text <> r.user_id))"
  );
  const values = raw.split("|").map(Number);
  assert.equal(values.length, 6, "Local Auth count query returned an unexpected shape.");
  assert.ok(values.every(Number.isSafeInteger), "Local Auth count query returned a non-integer.");
  return {
    users: values[0],
    identities: values[1],
    sessions: values[2],
    refreshTokens: values[3],
    flowState: values[4],
    brokenRefreshTokenLinks: values[5],
  };
};

let userId = null;
let flowStateInserted = false;

try {
  const email = "tombstone-replay-" + randomUUID() + "@example.test";
  const password = "Local-Replay-" + randomBytes(24).toString("hex") + "aA1!";

  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { purpose: "isolated-auth-hard-delete-and-durable-replay-test" },
    }),
  });
  assert.equal(created.status, 200, "Local Auth Admin API could not create its synthetic test user.");
  userId = created.data?.id;
  assert.ok(userId, "Local Auth Admin API did not return the synthetic test user ID.");
  safeUuid(userId);

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(signedIn.status, 200, "Local Auth could not issue a synthetic session.");
  assert.ok(signedIn.data?.access_token, "Local Auth did not issue an access token.");
  assert.ok(signedIn.data?.refresh_token, "Local Auth did not issue a refresh token.");

  const before = counts(userId);
  assert.equal(before.users, 1);
  assert.equal(before.identities, 1, "Sign-in did not create the synthetic email identity.");
  assert.ok(before.sessions >= 1, "Sign-in did not create an Auth session.");
  assert.ok(before.refreshTokens >= 1, "Sign-in did not create an Auth refresh token.");
  assert.equal(before.brokenRefreshTokenLinks, 0, "A refresh token has an invalid session link.");

  const idempotencyHash = randomBytes(32).toString("hex");
  const subjectRef = sqlAsServiceRole(
    "SELECT subject_ref FROM public.create_account_closure_request_v1(" +
      safeUuid(userId) + ",'" + idempotencyHash + "')"
  );
  assert.match(subjectRef, /^sub_[A-Za-z0-9_-]{12,96}$/);

  const restoreRef = opaqueRef("rst");
  const snapshotRef = opaqueRef("snap");
  const tombstoneRef = opaqueRef("tmb");
  const closureRef = sqlAsServiceRole(
    "SELECT closure_id FROM private.account_closure_operations WHERE subject_ref='" + subjectRef + "'"
  );
  assert.match(closureRef, /^clo_[A-Za-z0-9_-]{12,96}$/);

  const createdAt = new Date().toISOString();
  const retentionUntil = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString();
  const categoryDispositions = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map((category, index) => ({
    category,
    status: category === "shared_catalogue" ? "not_applicable" : "completed",
    evidenceRef: "evd_" + String(index + 1).padStart(12, "0"),
    retentionBasisCode: null,
    retentionUntil: null,
  }));
  const envelope = await createTombstoneEnvelopeV2({
    tombstoneRef,
    closureRef,
    subjectRef,
    closureEpoch: 1,
    policyVersion: "1.1.0",
    createdAt,
    retention: {
      verified: true,
      retentionUntil,
      bufferDays: 30,
      inventoryEvidenceRef: "evd_restore_inventory_0001",
      backupSnapshotRefs: [snapshotRef],
    },
    overallStatus: "completed_with_retention",
    allDataErasedClaimAllowed: false,
    categoryDispositions,
  });
  const envelopeSha256 = envelope.integritySha256;
  const manifestSha256 = sha256(JSON.stringify({
    restoreRef, snapshotRef, tombstoneRef, envelopeSha256,
  }));
  const restoreEvidence = "evd_restore_manifest_0001";

  sqlAsServiceRole(
    "SELECT public.start_account_restore_quarantine_v1('" + restoreRef + "','" + snapshotRef + "')"
  );
  sqlAsServiceRole(
    "SELECT public.attest_account_restore_sidecar_manifest_v1('" + restoreRef +
      "',1,'" + manifestSha256 + "','" + restoreEvidence + "')"
  );

  const categoryManifestJson = JSON.stringify(envelope.categoryDispositions).replaceAll("'", "''");
  const prepareSql =
    "SELECT target_ref || '|' || auth_user_id::text || '|' || auth_deletion_state || '|' || duplicate::text " +
    "FROM public.prepare_account_restore_replay_target_v2(" +
    "'" + restoreRef + "','" + snapshotRef + "','" + tombstoneRef + "','" + subjectRef + "',1," +
    "'" + manifestSha256 + "','" + envelopeSha256 + "','" + categoryManifestJson + "'::jsonb)";
  const prepared = sqlAsServiceRole(prepareSql);
  const [targetRef, mappedUserId, deletionState, duplicateText] = prepared.split("|");
  assert.match(targetRef, /^rpl_[A-Za-z0-9_-]{12,96}$/);
  assert.equal(mappedUserId, userId, "Replay target did not durably capture the restored Auth reference.");
  assert.equal(deletionState, "pending");
  assert.equal(duplicateText, "false");

  const duplicate = sqlAsServiceRole(prepareSql);
  assert.equal(duplicate, targetRef + "|" + userId + "|pending|true", "Replay target creation was not idempotent.");

  const verifiedCategories = categoryDispositions.filter(item => item.category !== "auth_identity");
  for (const item of verifiedCategories) {
    sqlAsServiceRole(
      "SELECT public.record_account_restore_replay_disposition_v2('" +
      targetRef + "','" + item.category + "','evd_replay_category_0001')"
    );
  }
  const verifiedCount = Number(sqlAsServiceRole(
    "SELECT count(*) FROM private.account_restore_replay_dispositions " +
    "WHERE target_ref='" + targetRef + "' AND application_state='verified'"
  ));
  assert.equal(verifiedCount, 21, "Non-identity category dispositions were not durably receipted.");

  // Purge once, then simulate a flow_state row racing into the gap before the Auth hard delete.
  sql(
    "INSERT INTO auth.flow_state (" +
    "id,user_id,authentication_method,provider_type,created_at,updated_at" +
    ") VALUES (gen_random_uuid()," + safeUuid(userId) + ",'oauth','email',now(),now())"
  );
  flowStateInserted = true;
  const firstPurge = Number(sqlAsServiceRole(
    "SELECT public.purge_account_restore_replay_flow_state_v2('" + targetRef + "')"
  ));
  assert.equal(firstPurge, 1, "Replay persistence did not purge the initial flow_state row.");
  flowStateInserted = false;

  sql(
    "INSERT INTO auth.flow_state (" +
    "id,user_id,authentication_method,provider_type,created_at,updated_at" +
    ") VALUES (gen_random_uuid()," + safeUuid(userId) + ",'oauth','email',now(),now())"
  );
  flowStateInserted = true;

  const deleted = await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(deleted.status, 200, "GoTrue Admin hard-delete request failed.");

  const afterAuthDelete = counts(userId);
  assert.equal(afterAuthDelete.users, 0, "GoTrue Admin did not hard-delete the user.");
  assert.equal(afterAuthDelete.identities, 0, "GoTrue Admin left the email identity behind.");
  assert.equal(afterAuthDelete.sessions, 0, "GoTrue Admin left sessions behind.");
  assert.equal(afterAuthDelete.refreshTokens, 0, "GoTrue Admin left session-linked refresh tokens behind.");
  assert.equal(afterAuthDelete.brokenRefreshTokenLinks, 0);
  assert.equal(afterAuthDelete.flowState, 1, "GoTrue unexpectedly removed the late-arriving flow_state row.");

  const secondPurge = Number(sqlAsServiceRole(
    "SELECT public.purge_account_restore_replay_flow_state_v2('" + targetRef + "')"
  ));
  assert.equal(secondPurge, 1, "Replay persistence did not remove the late-arriving flow_state row.");
  flowStateInserted = false;

  assert.deepEqual(counts(userId), {
    users: 0,
    identities: 0,
    sessions: 0,
    refreshTokens: 0,
    flowState: 0,
    brokenRefreshTokenLinks: 0,
  });

  sqlAsServiceRole(
    "SELECT public.mark_account_restore_replay_auth_deleted_v2('" +
      targetRef + "','evd_auth_deleted_0001')"
  );
  sqlAsServiceRole(
    "SELECT public.finalize_account_restore_replay_v2('" +
      targetRef + "','evd_replay_postconditions_0001')"
  );

  const receipt = sqlAsServiceRole(
    "SELECT disposition_applied::text || '|' || replay_target_ref || '|' || " +
    "manifest_sha256 || '|' || envelope_sha256 " +
    "FROM private.account_restore_tombstone_replays " +
    "WHERE restore_ref='" + restoreRef + "' AND tombstone_ref='" + tombstoneRef + "'"
  );
  assert.equal(receipt, "true|" + targetRef + "|" + manifestSha256 + "|" + envelopeSha256);

  const missingChecks = sqlAsServiceRole(
    "DO $release_gate$ BEGIN " +
    "BEGIN PERFORM public.release_account_restore_quarantine_v2('" + restoreRef +
    "','actor_restore_replay_ci_0001','evd_restore_release_0001'); " +
    "RAISE EXCEPTION 'Restore released without six evidence checks'; " +
    "EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END; END $release_gate$"
  );
  assert.equal(missingChecks, "", "Release gate should fail closed before evidence checks.");

  const releaseChecks = [
    "auth", "rls", "foreign_keys", "billing_links", "export_disabled", "provider_egress",
  ];
  for (const checkKey of releaseChecks) {
    const releaseEvidenceRef = "evd_release_" + checkKey + "_0001";
    const releaseEvidenceHash = sha256(restoreRef + ":" + checkKey + ":verified");
    sqlAsServiceRole(
      "SELECT public.record_account_restore_release_check_v2('" +
      restoreRef + "','" + checkKey + "','" + releaseEvidenceRef + "','" + releaseEvidenceHash + "')"
    );
  }

  const released = sqlAsServiceRole(
    "SELECT public.release_account_restore_quarantine_v2('" +
      restoreRef + "','actor_restore_replay_ci_0001','evd_restore_release_0001')"
  );
  assert.equal(released, "t", "Restore release did not require the verified v2 replay receipt.");

  console.log("PASS: v2 replay ledger durably detaches the restored subject, reconciles 22 categories, retries flow_state purge, confirms GoTrue hard deletion, verifies all residual Auth rows, writes a hash-bound receipt, and releases only the synthetic quarantine.");
} finally {
  if (userId) {
    try {
      if (flowStateInserted) sql("DELETE FROM auth.flow_state WHERE user_id = " + safeUuid(userId));
    } catch {
      // Continue synthetic Auth cleanup.
    }
    try {
      await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
        method: "DELETE",
        headers: adminHeaders,
      });
    } catch {
      // The Auth user may already have been hard-deleted.
    }
  }
}
