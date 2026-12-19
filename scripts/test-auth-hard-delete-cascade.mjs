import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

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
  assert.ok(value, name + " is required for the isolated Auth deletion test.");
}

const request = async (path, options) => {
  const response = await fetch(baseUrl + path, options);
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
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
    databaseUrl,
    "--no-psqlrc",
    "--set", "ON_ERROR_STOP=1",
    "--tuples-only",
    "--no-align",
    "--command", statement,
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
).trim();

const safeUuid = value => {
  assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  return "'" + value + "'::uuid";
};

const counts = userId => {
  const id = safeUuid(userId);
  // GoTrue v2.199 stores refresh_tokens.user_id as text, while sessions,
  // users and flow_state use UUID columns.
  const idText = "'" + userId + "'";
  const raw = sql(`
    SELECT
      (SELECT count(*) FROM auth.users WHERE id = ${id}) || '|' ||
      (SELECT count(*) FROM auth.sessions WHERE user_id = ${id}) || '|' ||
      (SELECT count(*) FROM auth.refresh_tokens WHERE user_id = ${idText}) || '|' ||
      (SELECT count(*) FROM auth.flow_state WHERE user_id = ${id}) || '|' ||
      (SELECT count(*) FROM auth.refresh_tokens r
        LEFT JOIN auth.sessions s ON s.id = r.session_id
        WHERE r.user_id = ${idText}
          AND (r.session_id IS NULL OR s.id IS NULL OR s.user_id::text <> r.user_id))
  `);
  const values = raw.split("|").map(Number);
  assert.equal(values.length, 5, "Local Auth count query returned an unexpected shape.");
  assert.ok(values.every(Number.isSafeInteger), "Local Auth count query returned a non-integer.");
  return {
    users: values[0],
    sessions: values[1],
    refreshTokens: values[2],
    flowState: values[3],
    brokenRefreshTokenLinks: values[4],
  };
};

let userId = null;
let flowStateInserted = false;

try {
  const email = "tombstone-cascade-" + randomUUID() + "@example.test";
  const password = "Local-Cascade-" + randomBytes(24).toString("hex") + "aA1!";

  const created = await request("/auth/v1/admin/users", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { purpose: "isolated-auth-hard-delete-cascade-test" },
    }),
  });
  assert.equal(created.status, 200, "Local Auth Admin API could not create its synthetic test user.");
  userId = created.data?.id;
  assert.ok(userId, "Local Auth Admin API did not return the synthetic user ID.");
  safeUuid(userId);

  const signedIn = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(signedIn.status, 200, "Local Auth could not issue a synthetic test session.");
  assert.ok(signedIn.data?.access_token, "Local Auth did not issue an access token.");
  assert.ok(signedIn.data?.refresh_token, "Local Auth did not issue a refresh token.");

  const before = counts(userId);
  assert.equal(before.users, 1, "Synthetic Auth user is missing before deletion.");
  assert.ok(before.sessions >= 1, "Sign-in did not create an Auth session.");
  assert.ok(before.refreshTokens >= 1, "Sign-in did not create an Auth refresh token.");
  assert.equal(before.brokenRefreshTokenLinks, 0, "A synthetic refresh token has a missing or cross-user session link.");

  sql(`
    INSERT INTO auth.flow_state (
      id, user_id, authentication_method, provider_type, created_at, updated_at
    )
    VALUES (gen_random_uuid(), ${safeUuid(userId)}, 'oauth', 'email', now(), now())
  `);
  flowStateInserted = true;

  const deleted = await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(deleted.status, 200, "GoTrue Admin hard-delete request failed.");

  const afterAuthDelete = counts(userId);
  assert.equal(afterAuthDelete.users, 0, "GoTrue Admin delete did not hard-delete the user.");
  assert.equal(afterAuthDelete.sessions, 0, "GoTrue Admin delete left sessions behind.");
  assert.equal(afterAuthDelete.refreshTokens, 0, "GoTrue Admin delete left session-linked refresh tokens behind.");
  assert.equal(afterAuthDelete.brokenRefreshTokenLinks, 0, "Refresh-token linkage check failed after Auth deletion.");
  assert.equal(afterAuthDelete.flowState, 1, "Expected flow_state to remain until the explicit closure cleanup step.");

  const purged = Number(sql(`
    WITH removed AS (
      DELETE FROM auth.flow_state WHERE user_id = ${safeUuid(userId)} RETURNING 1
    )
    SELECT count(*) FROM removed
  `));
  assert.equal(purged, 1, "Explicit flow_state cleanup did not remove the synthetic orphan.");

  const final = counts(userId);
  assert.deepEqual(final, {
    users: 0,
    sessions: 0,
    refreshTokens: 0,
    flowState: 0,
    brokenRefreshTokenLinks: 0,
  });

  flowStateInserted = false;
  console.log("PASS: GoTrue hard delete cascades the synthetic session and refresh token; explicit flow_state cleanup is required.");
} finally {
  if (userId) {
    try {
      if (flowStateInserted) {
        sql("DELETE FROM auth.flow_state WHERE user_id = " + safeUuid(userId));
      }
    } catch {
      // Continue cleanup through the local Auth Admin API.
    }
    try {
      await request("/auth/v1/admin/users/" + encodeURIComponent(userId), {
        method: "DELETE",
        headers: adminHeaders,
      });
    } catch {
      // The test may already have hard-deleted the synthetic user.
    }
  }
}
