#!/usr/bin/env bash
# Configure only the two approved R42 IAM roles. No Lambda/S3/KMS resources are changed.
set -Eeuo pipefail
export AWS_PAGER=""
ACCOUNT_EXPECTED="809379394707"
WORKER_ROLE="EinsteinMindsR42RecoveryWorkerRole"
WORKER_POLICY="EinsteinMindsR42RecoveryWorkerS3Kms"
DEPLOY_ROLE="EinsteinMindsR42BridgeDeployRole"
DEPLOY_POLICY="EinsteinMindsR42RecoveryDeployPolicy"
OIDC_ARN="arn:aws:iam::809379394707:oidc-provider/token.actions.githubusercontent.com"
POLICY_REF="e010c01b99c972d8afd389f3fe5a83093e6221e1"
RAW_BASE="https://raw.githubusercontent.com/HamUniversal/Einsteinminds/${POLICY_REF}/aws/lambda/r42-recovery-worker"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

stop() { printf '\nSTOP: %s\nNo further IAM changes were attempted.\n' "$*" >&2; exit 1; }
for cmd in aws jq curl git cmp; do command -v "$cmd" >/dev/null 2>&1 || stop "Required command missing: $cmd"; done

printf '1/5 Checking AWS account and approved GitHub OIDC provider...\n'
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
[[ "$ACCOUNT" == "$ACCOUNT_EXPECTED" ]] || stop "Wrong AWS account; expected $ACCOUNT_EXPECTED."
aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$OIDC_ARN" > "$TMP/oidc.json"
OIDC_URL="$(jq -r '.Url' "$TMP/oidc.json" | sed 's#^https://##')"
[[ "$OIDC_URL" == "token.actions.githubusercontent.com" ]] || stop "GitHub OIDC URL mismatch."
jq -e '(.ClientIDList | length) == 1 and .ClientIDList[0] == "sts.amazonaws.com"' "$TMP/oidc.json" >/dev/null || stop "GitHub OIDC audience mismatch."

printf '2/5 Downloading and verifying pinned IAM policy files...\n'
curl -fsSL "$RAW_BASE/role-policy.staging.json" -o "$TMP/worker-policy.json"
curl -fsSL "$RAW_BASE/deploy-role-trust.staging.json" -o "$TMP/deploy-trust.json"
curl -fsSL "$RAW_BASE/deploy-role-policy.staging.json" -o "$TMP/deploy-policy.json"
[[ "$(git hash-object "$TMP/worker-policy.json")" == "9cd8f19672bfca6c0be36c236a5cf598259c7516" ]] || stop "Worker policy file hash mismatch."
[[ "$(git hash-object "$TMP/deploy-trust.json")" == "eac18cb44a8fc0efacb7e4d3730095e718afaeac" ]] || stop "Deployment trust file hash mismatch."
[[ "$(git hash-object "$TMP/deploy-policy.json")" == "8d289ec98f1c1e930c51962f643f72e9b08eb567" ]] || stop "Deployment policy file hash mismatch."
jq -e . "$TMP/worker-policy.json" >/dev/null
jq -e . "$TMP/deploy-trust.json" >/dev/null
jq -e . "$TMP/deploy-policy.json" >/dev/null

printf '3/5 Preflighting both roles before any write...\n'
aws iam get-role --role-name "$WORKER_ROLE" > "$TMP/worker-role.json"
jq -e '
  (.Role.AssumeRolePolicyDocument.Statement | length) == 1 and
  .Role.AssumeRolePolicyDocument.Statement[0].Effect == "Allow" and
  .Role.AssumeRolePolicyDocument.Statement[0].Principal.Service == "lambda.amazonaws.com" and
  .Role.AssumeRolePolicyDocument.Statement[0].Action == "sts:AssumeRole"
' "$TMP/worker-role.json" >/dev/null || stop "Worker trust is not Lambda-only."
aws iam list-attached-role-policies --role-name "$WORKER_ROLE" > "$TMP/worker-attached.json"
jq -e '(.AttachedPolicies | length) == 0' "$TMP/worker-attached.json" >/dev/null || stop "Worker role has an unexpected managed policy."
aws iam list-role-policies --role-name "$WORKER_ROLE" > "$TMP/worker-policy-names.json"
jq -e --arg p "$WORKER_POLICY" '.PolicyNames == [$p]' "$TMP/worker-policy-names.json" >/dev/null || stop "Worker role does not have exactly its expected single inline policy."

DEPLOY_EXISTS="false"
DEPLOY_TRUST_STATE="new"
LEGACY_SUBJECT="repo:HamUniversal/Einsteinminds:ref:refs/heads/deploy/r42-recovery-bridge-20261229"
if aws iam get-role --role-name "$DEPLOY_ROLE" > "$TMP/deploy-role.json" 2> "$TMP/deploy-role.err"; then
  DEPLOY_EXISTS="true"
  aws iam list-attached-role-policies --role-name "$DEPLOY_ROLE" > "$TMP/deploy-attached.json"
  jq -e '(.AttachedPolicies | length) == 0' "$TMP/deploy-attached.json" >/dev/null || stop "Deployment role has an unexpected managed policy."
  aws iam list-role-policies --role-name "$DEPLOY_ROLE" > "$TMP/deploy-policy-names.json"
  jq -e --arg p "$DEPLOY_POLICY" '(.PolicyNames == [] or .PolicyNames == [$p])' "$TMP/deploy-policy-names.json" >/dev/null || stop "Deployment role has an unexpected inline policy."
  if jq -e --arg p "$DEPLOY_POLICY" '.PolicyNames == [$p]' "$TMP/deploy-policy-names.json" >/dev/null; then
    aws iam get-role-policy --role-name "$DEPLOY_ROLE" --policy-name "$DEPLOY_POLICY" --query PolicyDocument --output json > "$TMP/deploy-policy-current.json"
    jq -S . "$TMP/deploy-policy-current.json" > "$TMP/deploy-policy-current.sorted.json"
    jq -S . "$TMP/deploy-policy.json" > "$TMP/deploy-policy-expected.sorted.json"
    cmp -s "$TMP/deploy-policy-current.sorted.json" "$TMP/deploy-policy-expected.sorted.json" || stop "Existing deployment inline policy is not the exact reviewed policy."
  fi
  aws iam get-role --role-name "$DEPLOY_ROLE" --query 'Role.AssumeRolePolicyDocument' --output json > "$TMP/deploy-trust-actual.json"
  jq -S . "$TMP/deploy-trust-actual.json" > "$TMP/deploy-trust-actual.sorted.json"
  jq -S . "$TMP/deploy-trust.json" > "$TMP/deploy-trust-expected.sorted.json"
  if cmp -s "$TMP/deploy-trust-actual.sorted.json" "$TMP/deploy-trust-expected.sorted.json"; then
    DEPLOY_TRUST_STATE="new"
  else
    jq --arg sub "$LEGACY_SUBJECT" '.Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] = $sub' "$TMP/deploy-trust.json" > "$TMP/deploy-trust-legacy.json"
    jq -S . "$TMP/deploy-trust-legacy.json" > "$TMP/deploy-trust-legacy.sorted.json"
    cmp -s "$TMP/deploy-trust-actual.sorted.json" "$TMP/deploy-trust-legacy.sorted.json" || stop "Existing deployment role trust is neither the exact prior name-based subject nor the exact new immutable subject."
    DEPLOY_TRUST_STATE="legacy"
  fi
else
  grep -q "NoSuchEntity" "$TMP/deploy-role.err" || stop "Could not safely determine whether deployment role exists."
fi

printf '4/5 Applying the exact IAM policies and immutable OIDC trust...\\n'
aws iam put-role-policy --role-name "$WORKER_ROLE" --policy-name "$WORKER_POLICY" --policy-document "file://$TMP/worker-policy.json"
if [[ "$DEPLOY_EXISTS" == "false" ]]; then
  aws iam create-role \\
    --role-name "$DEPLOY_ROLE" \\
    --assume-role-policy-document "file://$TMP/deploy-trust.json" \\
    --description "Immutable-subject branch-pinned GitHub OIDC deploy role for synthetic R42 recovery worker" \\
    --max-session-duration 3600 > "$TMP/deploy-created.json"
elif [[ "$DEPLOY_TRUST_STATE" == "legacy" ]]; then
  aws iam update-assume-role-policy --role-name "$DEPLOY_ROLE" --policy-document "file://$TMP/deploy-trust.json"
fi
aws iam put-role-policy --role-name "$DEPLOY_ROLE" --policy-name "$DEPLOY_POLICY" --policy-document "file://$TMP/deploy-policy.json"

printf '5/5 Reading back and comparing exact policies and trust...\n'
aws iam get-role-policy --role-name "$WORKER_ROLE" --policy-name "$WORKER_POLICY" --query PolicyDocument --output json > "$TMP/worker-policy-readback.json"
jq -S . "$TMP/worker-policy.json" > "$TMP/worker-policy-expected.sorted.json"
jq -S . "$TMP/worker-policy-readback.json" > "$TMP/worker-policy-readback.sorted.json"
cmp -s "$TMP/worker-policy-expected.sorted.json" "$TMP/worker-policy-readback.sorted.json" || stop "Worker inline policy did not read back exactly."

aws iam get-role-policy --role-name "$DEPLOY_ROLE" --policy-name "$DEPLOY_POLICY" --query PolicyDocument --output json > "$TMP/deploy-policy-readback.json"
jq -S . "$TMP/deploy-policy.json" > "$TMP/deploy-policy-expected.sorted.json"
jq -S . "$TMP/deploy-policy-readback.json" > "$TMP/deploy-policy-readback.sorted.json"
cmp -s "$TMP/deploy-policy-expected.sorted.json" "$TMP/deploy-policy-readback.sorted.json" || stop "Deployment inline policy did not read back exactly."

aws iam get-role --role-name "$DEPLOY_ROLE" --query 'Role.AssumeRolePolicyDocument' --output json > "$TMP/deploy-trust-readback.json"
jq -S . "$TMP/deploy-trust.json" > "$TMP/deploy-trust-expected.sorted.json"
jq -S . "$TMP/deploy-trust-readback.json" > "$TMP/deploy-trust-readback.sorted.json"
cmp -s "$TMP/deploy-trust-expected.sorted.json" "$TMP/deploy-trust-readback.sorted.json" || stop "Deployment OIDC trust did not read back exactly."
aws iam list-attached-role-policies --role-name "$DEPLOY_ROLE" > "$TMP/deploy-attached-final.json"
jq -e '(.AttachedPolicies | length) == 0' "$TMP/deploy-attached-final.json" >/dev/null || stop "Deployment role has a managed policy."
aws iam list-role-policies --role-name "$DEPLOY_ROLE" > "$TMP/deploy-policy-names-final.json"
jq -e --arg p "$DEPLOY_POLICY" '.PolicyNames == [$p]' "$TMP/deploy-policy-names-final.json" >/dev/null || stop "Deployment role inline policy inventory is not exact."

printf '\nPASS: account %s verified.\n' "$ACCOUNT_EXPECTED"
printf 'PASS: GitHub OIDC provider exact (sts.amazonaws.com only).\n'
printf 'PASS: worker role trust remains Lambda-only; exact scoped inline policy written and read back.\n'
printf 'PASS: deployment role is branch-pinned to HamUniversal/Einsteinminds deploy/r42-recovery-bridge-20261229.\n'
printf 'PASS: deployment role has no managed policies and exactly one reviewed inline policy.\n'
printf 'PASS: no Lambda code/config, URL, trigger, schedule, S3 object, or KMS key policy changed.\n'
