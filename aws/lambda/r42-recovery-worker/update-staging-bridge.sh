#!/usr/bin/env bash
# Updates only the existing synthetic-only R42 Lambda after exact IAM preflight.
# It creates one encrypted synthetic tombstone under S3 COMPLIANCE Object Lock.
# It never creates a URL, trigger, schedule, or provider/learner deletion path.
set -Eeuo pipefail
export AWS_PAGER=""

REGION="us-west-2"
ACCOUNT_ID="809379394707"
FUNCTION="einsteinminds-r42-recovery-worker"
FUNCTION_ARN="arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker"
ROLE="EinsteinMindsR42RecoveryWorkerRole"
ROLE_ARN="arn:aws:iam::809379394707:role/EinsteinMindsR42RecoveryWorkerRole"
BUCKET="einsteinminds-r42-recovery-809379394707-us-west-2"
KMS_KEY_ARN="arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c"
POLICY_NAME="EinsteinMindsR42RecoveryWorkerS3Kms"

fail() {
  printf '\nSTOP: %s\nNo additional AWS changes were attempted after this check.\n' "$*" >&2
  exit 1
}
for command in aws jq node npm zip; do
  command -v "$command" >/dev/null 2>&1 || fail "Required command unavailable: $command"
done

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
[[ -f aws/lambda/r42-recovery-worker/index.mjs ]] || fail "Run from Einsteinminds repository root."
[[ -f aws/lambda/r42-recovery-worker/role-policy.staging.json ]] || fail "Exact staging role policy is missing."

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export AWS_DEFAULT_REGION="$REGION"

printf '=== AWS caller and account ===\n'
ACTUAL_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
[[ "$ACTUAL_ACCOUNT" == "$ACCOUNT_ID" ]] || fail "Wrong AWS account: expected $ACCOUNT_ID, got $ACTUAL_ACCOUNT."

printf '\n=== Existing Lambda boundary ===\n'
aws lambda get-function-configuration --function-name "$FUNCTION" --region "$REGION" > "$TMP/function-before.json"
jq -e --arg role "$ROLE_ARN" --arg arn "$FUNCTION_ARN" --arg bucket "$BUCKET" --arg key "$KMS_KEY_ARN" '
  .FunctionArn == $arn and
  .Role == $role and
  .Runtime == "nodejs22.x" and
  .Handler == "aws/lambda/r42-recovery-worker/index.handler" and
  .Architectures == ["x86_64"] and
  .Timeout <= 30 and
  .Environment.Variables.EM_R42_MODE == "synthetic-only" and
  .Environment.Variables.EM_R42_BUCKET == $bucket and
  .Environment.Variables.EM_R42_KMS_KEY_ARN == $key
' "$TMP/function-before.json" >/dev/null || fail "Existing Lambda identity/configuration differs from the reviewed synthetic-only contract."

if aws lambda get-function-url-config --function-name "$FUNCTION" --region "$REGION" > "$TMP/url.json" 2> "$TMP/url.err"; then
  fail "A Function URL exists; this bridge must remain private."
else
  grep -q "ResourceNotFoundException" "$TMP/url.err" || fail "Unable to verify Function URL absence."
fi

# AWS console preflight confirmed no event source mappings; update-function-code cannot create one.

if aws lambda get-policy --function-name "$FUNCTION" --region "$REGION" > "$TMP/resource-policy.json" 2> "$TMP/resource-policy.err"; then
  fail "A Lambda resource-based invoke policy exists; stop for review."
else
  grep -q "ResourceNotFoundException" "$TMP/resource-policy.err" || fail "Unable to verify Lambda resource policy absence."
fi

printf '\n=== Build encrypted worker package ===\n'
mkdir -p "$TMP/package/aws/lambda/r42-recovery-worker" "$TMP/package/supabase/functions/_shared"
cp aws/lambda/r42-recovery-worker/index.mjs "$TMP/package/aws/lambda/r42-recovery-worker/"
cp aws/lambda/r42-recovery-worker/worker.mjs "$TMP/package/aws/lambda/r42-recovery-worker/"
cp aws/lambda/r42-recovery-worker/package.json "$TMP/package/"
cp supabase/functions/_shared/account-tombstone-envelope-v2.mjs "$TMP/package/supabase/functions/_shared/"
(
  cd "$TMP/package"
  npm install --omit=dev --no-audit --no-fund
  zip -qr "$TMP/r42-recovery-worker.zip" .
)
[[ -s "$TMP/r42-recovery-worker.zip" ]] || fail "Lambda package was not created."

printf '\n=== Update existing Lambda code only ===\n'
aws lambda update-function-code \
  --function-name "$FUNCTION" \
  --zip-file "fileb://$TMP/r42-recovery-worker.zip" \
  --region "$REGION" > "$TMP/update-code.json"
EXPECTED_CODE_SHA="$(jq -er '.CodeSha256' "$TMP/update-code.json")"
[[ -n "$EXPECTED_CODE_SHA" ]] || fail "Lambda update response did not include CodeSha256."

# The AWS CLI function-updated-v2 waiter calls lambda:GetFunction, which is
# intentionally excluded from the deploy role. Poll the already-authorized
# GetFunctionConfiguration API instead, with a strict two-minute bound.
for attempt in {1..60}; do
  aws lambda get-function-configuration --function-name "$FUNCTION" --region "$REGION" > "$TMP/function-after.json"
  UPDATE_STATUS="$(jq -r '.LastUpdateStatus // empty' "$TMP/function-after.json")"
  ACTUAL_CODE_SHA="$(jq -r '.CodeSha256 // empty' "$TMP/function-after.json")"
  if [[ "$UPDATE_STATUS" == "Successful" ]]; then
    [[ "$ACTUAL_CODE_SHA" == "$EXPECTED_CODE_SHA" ]] || fail "Lambda code SHA readback does not match the accepted update."
    break
  fi
  if [[ "$UPDATE_STATUS" == "Failed" ]]; then
    cat "$TMP/function-after.json" >&2
    fail "Lambda code update failed: $(jq -r '.LastUpdateStatusReason // "no reason supplied"' "$TMP/function-after.json")"
  fi
  sleep 2
done
[[ "$(jq -r '.LastUpdateStatus // empty' "$TMP/function-after.json")" == "Successful" ]] || fail "Lambda code update did not finish within 120 seconds."
jq -e --arg role "$ROLE_ARN" --arg arn "$FUNCTION_ARN" '
  .State == "Active" and
  .LastUpdateStatus == "Successful" and
  .FunctionArn == $arn and
  .Role == $role and
  .Runtime == "nodejs22.x" and
  .Handler == "aws/lambda/r42-recovery-worker/index.handler" and
  .Environment.Variables.EM_R42_MODE == "synthetic-only"
' "$TMP/function-after.json" >/dev/null || fail "Lambda update readback failed."

printf '\n=== One synthetic-only encrypted sidecar smoke test ===\n'
node scripts/create-r42-recovery-worker-synthetic-event.mjs "$TMP/synthetic-event.json"
aws lambda invoke \
  --function-name "$FUNCTION" \
  --invocation-type RequestResponse \
  --cli-binary-format raw-in-base64-out \
  --payload "fileb://$TMP/synthetic-event.json" \
  --region "$REGION" \
  "$TMP/worker-response.json" > "$TMP/invoke-meta.json"

jq -e '.StatusCode == 200 and .FunctionError == null' "$TMP/invoke-meta.json" >/dev/null || {
  cat "$TMP/invoke-meta.json" >&2
  cat "$TMP/worker-response.json" >&2
  fail "Synthetic Lambda invocation failed."
}
jq -e '
  .ok == true and
  .mode == "synthetic-only" and
  .provider == "aws-s3-object-lock" and
  .scope == "synthetic-staging-only" and
  .region == "us-west-2" and
  .encryptionAlgorithm == "AES-256-GCM" and
  (.ciphertextSha256 | type == "string" and test("^[a-f0-9]{64}$")) and
  (.envelopeSha256 | type == "string" and test("^[a-f0-9]{64}$")) and
  (.objectSha256 | type == "string" and test("^[a-f0-9]{64}$")) and
  .immutableStorageVerified == true and
  .readbackVerified == true and
  .categoryCount == 22 and
  .personalDataFieldsStored == 0 and
  .providerCalls == 0 and
  .authDeletionCalls == 0 and
  .objectLockMode == "COMPLIANCE" and
  (.objectKey | startswith("staging/tombstones/")) and
  (.objectVersionId | type == "string" and length > 0 and . != "null")
' "$TMP/worker-response.json" >/dev/null || {
  cat "$TMP/worker-response.json" >&2
  fail "Synthetic worker response did not satisfy the bridge contract."
}

OBJECT_KEY="$(jq -r '.objectKey' "$TMP/worker-response.json")"
VERSION_ID="$(jq -r '.objectVersionId' "$TMP/worker-response.json")"
EXPECTED_SHA="$(jq -r '.objectSha256' "$TMP/worker-response.json")"
EXPECTED_CIPHER_SHA="$(jq -r '.ciphertextSha256' "$TMP/worker-response.json")"
EXPECTED_ENVELOPE_SHA="$(jq -r '.envelopeSha256' "$TMP/worker-response.json")"
EXPECTED_RETENTION="$(jq -r '.retentionUntil' "$TMP/worker-response.json")"

# The Lambda itself performs exact-version HEAD and GET, checks Object Lock/SSE-KMS metadata,
# unwraps the data key with KMS, authenticates AES-256-GCM and compares the recovered envelope.
# The GitHub deploy identity intentionally has no S3 or KMS permissions.
printf '\n=== PASS: encrypted AWS recovery bridge worker updated ===\n'
printf 'Account: %s\n' "$ACCOUNT_ID"
printf 'Function: %s\n' "$FUNCTION_ARN"
printf 'S3 object: s3://%s/%s\n' "$BUCKET" "$OBJECT_KEY"
printf 'S3 VersionId: %s\n' "$VERSION_ID"
printf 'AES-256-GCM envelope SHA-256: %s\n' "$EXPECTED_ENVELOPE_SHA"
printf 'Ciphertext SHA-256: %s\n' "$EXPECTED_CIPHER_SHA"
printf 'Object SHA-256: %s\n' "$EXPECTED_SHA"
printf 'Retention: %s (COMPLIANCE)\n' "$EXPECTED_RETENTION"
printf 'Invoke URL: none; triggers/schedules: none\n'
printf 'Provider calls: 0; Auth deletions: 0; real learner data: 0\n'
