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
for command in aws jq node npm zip sha256sum; do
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

printf '\n=== Exact Lambda execution-role trust ===\n'
aws iam get-role --role-name "$ROLE" > "$TMP/role.json"
jq -e '
  (.Role.AssumeRolePolicyDocument.Statement | length) == 1 and
  .Role.AssumeRolePolicyDocument.Statement[0].Effect == "Allow" and
  .Role.AssumeRolePolicyDocument.Statement[0].Principal.Service == "lambda.amazonaws.com" and
  .Role.AssumeRolePolicyDocument.Statement[0].Action == "sts:AssumeRole"
' "$TMP/role.json" >/dev/null || fail "Lambda execution role trust is broader than the approved Lambda-only contract."

aws iam list-attached-role-policies --role-name "$ROLE" > "$TMP/attached.json"
jq -e '(.AttachedPolicies | length) == 0' "$TMP/attached.json" >/dev/null || fail "Unexpected managed policy attached to execution role."

aws iam list-role-policies --role-name "$ROLE" > "$TMP/policy-names.json"
jq -e --arg name "$POLICY_NAME" '.PolicyNames == [$name]' "$TMP/policy-names.json" >/dev/null || fail "Execution role must have only the expected inline policy."

aws iam get-role-policy --role-name "$ROLE" --policy-name "$POLICY_NAME" > "$TMP/policy-actual.json"
jq -S '.PolicyDocument' "$TMP/policy-actual.json" > "$TMP/policy-actual.sorted.json"
jq -S . aws/lambda/r42-recovery-worker/role-policy.staging.json > "$TMP/policy-expected.sorted.json"
cmp -s "$TMP/policy-actual.sorted.json" "$TMP/policy-expected.sorted.json" || fail "Execution role policy does not match role-policy.staging.json. Stop and reconcile it in IAM; this script does not change IAM."

printf '\n=== Bucket security preflight ===\n'
aws s3api get-public-access-block --bucket "$BUCKET" > "$TMP/public.json"
jq -e '
  .PublicAccessBlockConfiguration.BlockPublicAcls == true and
  .PublicAccessBlockConfiguration.IgnorePublicAcls == true and
  .PublicAccessBlockConfiguration.BlockPublicPolicy == true and
  .PublicAccessBlockConfiguration.RestrictPublicBuckets == true
' "$TMP/public.json" >/dev/null || fail "Bucket public access block is not fully enabled."

aws s3api get-bucket-ownership-controls --bucket "$BUCKET" > "$TMP/ownership.json"
jq -e '.OwnershipControls.Rules[0].ObjectOwnership == "BucketOwnerEnforced"' "$TMP/ownership.json" >/dev/null || fail "Bucket ownership must be BucketOwnerEnforced."

aws s3api get-bucket-versioning --bucket "$BUCKET" > "$TMP/versioning.json"
jq -e '.Status == "Enabled"' "$TMP/versioning.json" >/dev/null || fail "Bucket versioning is not enabled."

aws s3api get-object-lock-configuration --bucket "$BUCKET" > "$TMP/object-lock.json"
jq -e '
  .ObjectLockConfiguration.ObjectLockEnabled == "Enabled" and
  .ObjectLockConfiguration.Rule.DefaultRetention.Mode == "COMPLIANCE" and
  .ObjectLockConfiguration.Rule.DefaultRetention.Days == 30
' "$TMP/object-lock.json" >/dev/null || fail "Expected 30-day COMPLIANCE default is not present."

aws s3api get-bucket-encryption --bucket "$BUCKET" > "$TMP/encryption.json"
jq -e --arg key "$KMS_KEY_ARN" '
  any(.ServerSideEncryptionConfiguration.Rules[]?;
    .ApplyServerSideEncryptionByDefault.SSEAlgorithm == "aws:kms" and
    .ApplyServerSideEncryptionByDefault.KMSMasterKeyID == $key and
    .BucketKeyEnabled != true
  )
' "$TMP/encryption.json" >/dev/null || fail "Bucket SSE-KMS key or bucket-key setting differs."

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

aws lambda list-event-source-mappings --function-name "$FUNCTION" --region "$REGION" > "$TMP/event-sources.json"
jq -e '(.EventSourceMappings | length) == 0' "$TMP/event-sources.json" >/dev/null || fail "Unexpected Lambda event source mapping exists."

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
aws lambda wait function-updated-v2 --function-name "$FUNCTION" --region "$REGION"
aws lambda get-function-configuration --function-name "$FUNCTION" --region "$REGION" > "$TMP/function-after.json"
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

aws s3api head-object \
  --bucket "$BUCKET" --key "$OBJECT_KEY" --version-id "$VERSION_ID" \
  --region "$REGION" > "$TMP/object-head.json"

jq -e \
  --arg key "$KMS_KEY_ARN" \
  --arg version "$VERSION_ID" \
  --arg objectSha "$EXPECTED_SHA" \
  --arg cipherSha "$EXPECTED_CIPHER_SHA" \
  --arg envelopeSha "$EXPECTED_ENVELOPE_SHA" '
  .VersionId == $version and
  .ServerSideEncryption == "aws:kms" and
  .SSEKMSKeyId == $key and
  .ObjectLockMode == "COMPLIANCE" and
  .Metadata.sha256 == $objectSha and
  .Metadata.ciphertext_sha256 == $cipherSha and
  .Metadata.envelope_sha256 == $envelopeSha and
  .Metadata.encryption_algorithm == "AES-256-GCM"
' "$TMP/object-head.json" >/dev/null || fail "Independent S3 version/encryption/retention metadata verification failed."

node -e '
 const fs=require("node:fs");
 const head=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
 const required=Date.parse(process.argv[2]);
 if (!Number.isFinite(required) || !head.ObjectLockRetainUntilDate ||
     Date.parse(head.ObjectLockRetainUntilDate) < required) process.exit(1);
' "$TMP/object-head.json" "$EXPECTED_RETENTION" || fail "Object Lock retention does not cover the exact envelope horizon."

aws s3api get-object \
  --bucket "$BUCKET" --key "$OBJECT_KEY" --version-id "$VERSION_ID" \
  --region "$REGION" "$TMP/object-readback.json" > "$TMP/object-get-meta.json"
ACTUAL_SHA="$(sha256sum "$TMP/object-readback.json" | awk '{print $1}')"
[[ "$ACTUAL_SHA" == "$EXPECTED_SHA" ]] || fail "Independent versioned S3 read-back SHA-256 mismatch."

printf '\n=== PASS: encrypted AWS recovery bridge worker updated ===\n'
printf 'Account: %s\n' "$ACCOUNT_ID"
printf 'Function: %s\n' "$FUNCTION_ARN"
printf 'S3 object: s3://%s/%s\n' "$BUCKET" "$OBJECT_KEY"
printf 'S3 VersionId: %s\n' "$VERSION_ID"
printf 'AES-256-GCM envelope SHA-256: %s\n' "$EXPECTED_ENVELOPE_SHA"
printf 'Ciphertext SHA-256: %s\n' "$EXPECTED_CIPHER_SHA"
printf 'Object SHA-256: %s\n' "$ACTUAL_SHA"
printf 'Retention: %s (COMPLIANCE)\n' "$EXPECTED_RETENTION"
printf 'Invoke URL: none; triggers/schedules: none\n'
printf 'Provider calls: 0; Auth deletions: 0; real learner data: 0\n'
