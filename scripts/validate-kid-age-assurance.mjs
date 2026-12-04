import fs from "node:fs";
import assert from "node:assert/strict";

const edge = fs.readFileSync("supabase/functions/kid-age-assurance/index.ts", "utf8");
const shared = fs.readFileSync("supabase/functions/_shared/kid-age-assurance.mjs", "utf8");
const migration = fs.readFileSync("supabase/migrations/20261204200000_r42_kid_age_assurance.sql", "utf8");

assert.match(edge, /authenticatedUser\(req\)/);
assert.match(edge, /KID_API_KEY/);
assert.match(edge, /KID_WEBHOOK_SECRET/);
assert.match(edge, /widget\/generate-e2e-url/);
assert.match(edge, /widget\/get-status/);
assert.match(edge, /session\/get/);
assert.match(edge, /verifyWebhookSignature/);
assert.match(edge, /No eligibility or learning-record access was granted/);
assert.doesNotMatch(edge, /dateOfBirth|date_of_birth|identity_document|biometric_template/i);
assert.doesNotMatch(edge, /skipVerification|skipPermissions|skipDataNotices/);
assert.match(shared, /HMAC/);
assert.match(shared, /Math\.abs\(nowSeconds - seconds\) > 300/);
assert.match(shared, /family\.test\.k-id\.com/);
assert.match(migration, /enable row level security/i);
assert.match(migration, /revoke all on public\.kid_age_assurance_sessions from public, anon, authenticated/i);
assert.match(migration, /grant select, insert, update, delete on public\.kid_age_assurance_sessions to service_role/i);
assert.match(migration, /revoke all on public\.kid_age_assurance_events from public, anon, authenticated/i);
assert.match(migration, /grant select, insert on public\.kid_age_assurance_events to service_role/i);
console.log("k-ID age-assurance release guard: PASS");
