import fs from "node:fs";

const sql = fs.readFileSync(
  "supabase/r42/account_closure_tombstone_storage_bridge_v1.sql",
  "utf8",
);
const checks = [
  ["context is staging synthetic-only", /lower\(coalesce\(u\.email, ''\)\) LIKE '%@example\.invalid'/],
  ["context requires a confirmed identity", /u\.email_confirmed_at IS NOT NULL/],
  ["retention uses backup expiry plus 30 days", /greatest\(coalesce\(max\(s\.expires_at\), o\.requested_at\), o\.requested_at\)\s*\+ interval '30 days'/],
  ["AWS Object Lock evidence is required", /aws_tombstone_published_verified/],
  ["immutable storage and readback must both be verified", /immutableStorageVerified' IS DISTINCT FROM 'true'[\s\S]*?readbackVerified' IS DISTINCT FROM 'true'/],
  ["missing evidence fields fail closed", /region' IS DISTINCT FROM 'us-west-2'[\s\S]*?retentionUntil[\s\S]*?IS DISTINCT FROM p_retention_until/],
  ["S3 region is fixed to us-west-2", /->>'region' IS DISTINCT FROM 'us-west-2'/],
  ["only staging tombstone prefix is accepted", /LIKE 'staging\/tombstones\/%'/],
  ["receipt RPC is SECURITY INVOKER", /record_account_closure_tombstone_sidecar_v1[\s\S]*?LANGUAGE plpgsql\s+SECURITY INVOKER/],
  ["public and authenticated execution are revoked", /REVOKE ALL ON FUNCTION public\.record_account_closure_tombstone_sidecar_v1[\s\S]*?FROM PUBLIC, anon, authenticated/],
  ["service role is the only execution grant", /GRANT EXECUTE ON FUNCTION public\.record_account_closure_tombstone_sidecar_v1[\s\S]*?TO service_role/],
];

const failed = [];
for (const [label, pattern] of checks) {
  if (!pattern.test(sql)) failed.push(label);
  else console.log(`PASS ${label}`);
}
if (failed.length) {
  for (const label of failed) console.error(`FAIL ${label}`);
  process.exit(1);
}
console.log(`Validated ${checks.length} tombstone bridge security/source invariants.`);
