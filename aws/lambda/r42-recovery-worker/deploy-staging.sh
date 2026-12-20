#!/usr/bin/env bash
# Deploys only the isolated synthetic R42 sidecar publisher into AWS staging.
# No Function URL, trigger, schedule, provider call, or learner deletion is configured.
set -Eeuo pipefail
export AWS_PAGER=""

REGION="us-west-2"
export AWS_DEFAULT_REGION="$REGION"
ACCOUNT_ID="809379394707"
FUNCTION="einsteinminds-r42-recovery-worker"
ROLE="EinsteinMindsR42RecoveryWorkerRole"
ROLE_ARN="arn:aws:iam::809379394707:role/EinsteinMindsR42RecoveryWorkerRole"
BUCKET="einsteinminds-r42-recovery-809379394707-us-west-2"
KMS_KEY_ARN="arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c"
LOG_GROUP="/aws/lambda/einsteinminds-r42-recovery-worker"
FUNCTION_ARN="arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker"
POLICY_NAME="EinsteinMindsR42RecoveryWorkerS3Kms"

fail() { printf '\nERROR: %s\nNo broader permissions or production changes were attempted.\n' "$*" >&2; exit 1; }
for command in aws jq node npm zip sha256sum; do
  command -v "$command" >/dev/null 2>&1 || fail "Required command unavailable: $command"
done

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
[[ -f aws/lambda/r42-recovery-worker/index.mjs ]] || fail "Run from the Einsteinminds repository root."
[[ -f supabase/functions/_shared/account-tombstone-envelope-v2.mjs ]] || fail "Shared tombstone envelope module is missing."

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

printf '=== Account preflight ===\n'
ACTUAL_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
[[ "$ACTUAL_ACCOUNT" == "$ACCOUNT_ID" ]] || fail "Wrong AWS account: expected $ACCOUNT_ID, got $ACTUAL_ACCOUNT."
printf 'AWS account %s verified.\n' "$ACTUAL_ACCOUNT"

printf '\n=== Staging bucket preflight ===\n'
aws s3api get-public-access-block --bucket "$BUCKET" > "$TMP/public.json"
jq -e '
  .PublicAccessBlockConfiguration.BlockPublicAcls == true and
  .PublicAccessBlockConfiguration.IgnorePublicAcls == true and
  .PublicAccessBlockConfiguration.BlockPublicPolicy == true and
  .PublicAccessBlockConfiguration.RestrictPublicBuckets == true
' "$TMP/public.json" >/dev/null || fail "Staging bucket public access block is not fully enabled."

aws s3api get-bucket-ownership-controls --bucket "$BUCKET" > "$TMP/ownership.json"
jq -e '.OwnershipControls.Rules[0].ObjectOwnership == "BucketOwnerEnforced"' "$TMP/ownership.json" >/dev/null || fail "Staging bucket ownership is not BucketOwnerEnforced."

aws s3api get-bucket-versioning --bucket "$BUCKET" > "$TMP/versioning.json"
jq -e '.Status == "Enabled"' "$TMP/versioning.json" >/dev/null || fail "Staging bucket versioning is not enabled."

aws s3api get-object-lock-configuration --bucket "$BUCKET" > "$TMP/lock.json"
jq -e '
  .ObjectLockConfiguration.ObjectLockEnabled == "Enabled" and
  .ObjectLockConfiguration.Rule.DefaultRetention.Mode == "COMPLIANCE" and
  .ObjectLockConfiguration.Rule.DefaultRetention.Days == 30
' "$TMP/lock.json" >/dev/null || fail "Staging bucket must use the verified 30-day COMPLIANCE default."

aws s3api get-bucket-encryption --bucket "$BUCKET" > "$TMP/encryption.json"
jq -e --arg key "$KMS_KEY_ARN" '
  any(.ServerSideEncryptionConfiguration.Rules[]?;
    .ApplyServerSideEncryptionByDefault.SSEAlgorithm == "aws:kms" and
    .ApplyServerSideEncryptionByDefault.KMSMasterKeyID == $key and
    .BucketKeyEnabled != true
  )
' "$TMP/encryption.json" >/dev/null || fail "Staging bucket SSE-KMS key or Bucket Key setting is not exact."

printf '\n=== IAM role and permission preflight ===\n'
aws iam get-role --role-name "$ROLE" > "$TMP/role.json" || fail "Required staging execution role does not exist."
jq -e '
  (.Role.AssumeRolePolicyDocument.Statement | length) == 1 and
  .Role.AssumeRolePolicyDocument.Statement[0].Effect == "Allow" and
  .Role.AssumeRolePolicyDocument.Statement[0].Principal.Service == "lambda.amazonaws.com" and
  .Role.AssumeRolePolicyDocument.Statement[0].Action == "sts:AssumeRole"
' "$TMP/role.json" >/dev/null || fail "Role trust policy differs from the expected Lambda-only trust."

aws iam list-attached-role-policies --role-name "$ROLE" > "$TMP/attached.json"
jq -e '(.AttachedPolicies | length) == 0' "$TMP/attached.json" >/dev/null || fail "Managed policies are attached; refusing to deploy."

aws iam list-role-policies --role-name "$ROLE" > "$TMP/inline-names.json"
jq -e --arg name "$POLICY_NAME" '.PolicyNames == [$name]' "$TMP/inline-names.json" >/dev/null || fail "The role must have only the expected inline policy."

cat > "$TMP/policy.expected.json" <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListOnlyStagingPrefix",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::$BUCKET",
      "Condition": {
        "StringLike": {"s3:prefix": ["staging/", "staging/*"]},
        "ArnEquals": {"lambda:SourceFunctionArn": "$FUNCTION_ARN"}
      }
    },
    {
      "Sid": "ReadWriteOnlyStagingObjects",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:AbortMultipartUpload", "s3:GetObjectRetention"],
      "Resource": "arn:aws:s3:::$BUCKET/staging/*",
      "Condition": {"ArnEquals": {"lambda:SourceFunctionArn": "$FUNCTION_ARN"}}
    },
    {
      "Sid": "UseKmsOnlyForStagingS3Objects",
      "Effect": "Allow",
      "Action": ["kms:Decrypt", "kms:GenerateDataKey"],
      "Resource": "$KMS_KEY_ARN",
      "Condition": {
        "StringEquals": {"kms:ViaService": "s3.$REGION.amazonaws.com"},
        "StringLike": {"kms:EncryptionContext:aws:s3:arn": "arn:aws:s3:::$BUCKET/staging/*"},
        "ArnEquals": {"lambda:SourceFunctionArn": "$FUNCTION_ARN"}
      }
    },
    {
      "Sid": "WriteOnlyToDedicatedLambdaLogGroup",
      "Effect": "Allow",
      "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
      "Resource": "arn:aws:logs:$REGION:$ACCOUNT_ID:log-group:$LOG_GROUP:log-stream:*",
      "Condition": {"ArnEquals": {"lambda:SourceFunctionArn": "$FUNCTION_ARN"}}
    }
  ]
}
JSON
aws iam get-role-policy --role-name "$ROLE" --policy-name "$POLICY_NAME" > "$TMP/policy.actual.json"
jq -S '.PolicyDocument' "$TMP/policy.actual.json" > "$TMP/policy.actual.sorted.json"
jq -S . "$TMP/policy.expected.json" > "$TMP/policy.expected.sorted.json"
cmp -s "$TMP/policy.actual.sorted.json" "$TMP/policy.expected.sorted.json" || fail "The role inline policy differs from the exact staging-only permission contract."

aws logs describe-log-groups --log-group-name-prefix "$LOG_GROUP" --region "$REGION" > "$TMP/log-groups.json"
jq -e --arg name "$LOG_GROUP" '
  any(.logGroups[]?; .logGroupName == $name and .retentionInDays == 7)
' "$TMP/log-groups.json" >/dev/null || fail "Dedicated CloudWatch log group is missing or does not have 7-day retention."

printf 'Bucket, role trust, single inline permission policy, and 7-day log retention all verified.\n'

printf '\n=== Function preflight ===\n'
if aws lambda get-function --function-name "$FUNCTION" --region "$REGION" > "$TMP/existing-function.json" 2> "$TMP/get-function.err"; then
  fail "Lambda function already exists. It was not overwritten; inspect it before any update."
else
  grep -q "ResourceNotFoundException" "$TMP/get-function.err" || {
    cat "$TMP/get-function.err" >&2
    fail "Could not verify Lambda function absence; refusing to create a possibly duplicate function."
  }
fi

printf '\n=== Build isolated Lambda package ===\n'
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
[[ -s "$TMP/r42-recovery-worker.zip" ]] || fail "Lambda zip was not created."
printf 'Package size: %s bytes\n' "$(wc -c < "$TMP/r42-recovery-worker.zip" | tr -d ' ')"

printf '\n=== Create staging-only Lambda (no URL, trigger, or schedule) ===\n'
aws lambda create-function \
  --function-name "$FUNCTION" \
  --runtime nodejs22.x \
  --handler aws/lambda/r42-recovery-worker/index.handler \
  --role "$ROLE_ARN" \
  --description "Synthetic-only R42 tombstone sidecar publisher; no account deletion or provider calls" \
  --timeout 30 \
  --memory-size 256 \
  --architectures x86_64 \
  --environment "Variables={EM_R42_MODE=synthetic-only,EM_R42_BUCKET=$BUCKET,EM_R42_KMS_KEY_ARN=$KMS_KEY_ARN}" \
  --zip-file "fileb://$TMP/r42-recovery-worker.zip" \
  --region "$REGION" > "$TMP/create-function.json"

aws lambda wait function-active-v2 --function-name "$FUNCTION" --region "$REGION"
aws lambda get-function-configuration --function-name "$FUNCTION" --region "$REGION" > "$TMP/function-config.json"
jq -e --arg role "$ROLE_ARN" --arg arn "$FUNCTION_ARN" '
  .State == "Active" and .LastUpdateStatus == "Successful" and
  .Role == $role and .Runtime == "nodejs22.x" and
  .Handler == "aws/lambda/r42-recovery-worker/index.handler" and
  .FunctionArn == $arn and
  .Environment.Variables.EM_R42_MODE == "synthetic-only"
' "$TMP/function-config.json" >/dev/null || fail "Created Lambda configuration did not pass its exact staging-only read-back."

printf '\n=== Generate and invoke one synthetic fixture ===\n'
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
  .categoryCount == 22 and
  .personalDataFieldsStored == 0 and
  .providerCalls == 0 and
  .authDeletionCalls == 0 and
  .objectLockMode == "COMPLIANCE" and
  (.objectKey | startswith("staging/synthetic/"))
' "$TMP/worker-response.json" >/dev/null || {
  cat "$TMP/worker-response.json" >&2
  fail "Synthetic Lambda response did not satisfy the worker's output contract."
}

OBJECT_KEY="$(jq -r '.objectKey' "$TMP/worker-response.json")"
EXPECTED_SHA="$(jq -r '.sha256' "$TMP/worker-response.json")"
aws s3api head-object --bucket "$BUCKET" --key "$OBJECT_KEY" --region "$REGION" > "$TMP/object-head.json"
jq -e --arg key "$KMS_KEY_ARN" --arg sha "$EXPECTED_SHA" '
  .ServerSideEncryption == "aws:kms" and
  .SSEKMSKeyId == $key and
  .ObjectLockMode == "COMPLIANCE" and
  .Metadata.sha256 == $sha
' "$TMP/object-head.json" >/dev/null || fail "S3 object encryption, checksum metadata or Object Lock verification failed."

aws s3api get-object --bucket "$BUCKET" --key "$OBJECT_KEY" --region "$REGION" "$TMP/object-readback.json" > "$TMP/object-get-meta.json"
ACTUAL_SHA="$(sha256sum "$TMP/object-readback.json" | awk '{print $1}')"
[[ "$ACTUAL_SHA" == "$EXPECTED_SHA" ]] || fail "Independent S3 read-back checksum did not match the Lambda response."

printf '\n=== SUCCESS: STAGING WORKER VERIFIED ===\n'
printf 'Function ARN: %s\n' "$FUNCTION_ARN"
printf 'Runtime: nodejs22.x\n'
printf 'Invoke URL: none (function has no public URL)\n'
printf 'Triggers/schedules: none\n'
printf 'S3 object: s3://%s/%s\n' "$BUCKET" "$OBJECT_KEY"
printf 'Object SHA-256: %s\n' "$ACTUAL_SHA"
printf 'SSE-KMS key: %s\n' "$KMS_KEY_ARN"
printf 'Object Lock: COMPLIANCE; verified against envelope retention\n'
printf 'Worker mode: synthetic-only; provider calls 0; Auth deletion calls 0\n'
printf 'Production resources: untouched\n'
printf '\nThe synthetic object is intentionally immutable and expires from COMPLIANCE retention after the bucket lock period. No live learner data was used.\n'
