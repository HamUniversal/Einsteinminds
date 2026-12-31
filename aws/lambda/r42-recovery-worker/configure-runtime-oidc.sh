#!/usr/bin/env bash
# Installs a dedicated Supabase-Auth OIDC runtime role for one synthetic R42 Lambda.
# Run in AWS CloudShell after creating the dedicated synthetic Auth user in acceptance.
# This script does not deploy or invoke Lambda and does not create URLs, triggers, or schedules.
set -Eeuo pipefail
export AWS_PAGER=""

ACCOUNT_ID="809379394707"
REGION="us-west-2"
PROJECT_REF="vtxgzbpywzfsxuqrbcfn"
OIDC_ISSUER="https://${PROJECT_REF}.supabase.co/auth/v1"
OIDC_PROVIDER_PATH="${PROJECT_REF}.supabase.co/auth/v1"
OIDC_PROVIDER_ARN="arn:aws:iam::${ACCOUNT_ID}:oidc-provider/${OIDC_PROVIDER_PATH}"
OIDC_AUDIENCE="authenticated"
OIDC_CLAIM_PREFIX="${OIDC_PROVIDER_PATH}"
ROLE_NAME="EinsteinMindsR42BridgeRuntimeRole"
POLICY_NAME="EinsteinMindsR42RuntimeInvokePolicy"
FUNCTION_ARN="arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker"
SUBJECT_ID="${1:-${R42_OIDC_SUBJECT:-}}"

fail() { printf '\nSTOP: %s\nNo Lambda code/config or data changes were attempted.\n' "$*" >&2; exit 1; }
for cmd in aws curl jq; do command -v "$cmd" >/dev/null 2>&1 || fail "Required command unavailable: $cmd"; done
[[ "$SUBJECT_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ ]] || fail "Pass the dedicated synthetic Supabase Auth user UUID as the first argument."
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$ACCOUNT_ID" ]] || fail "Wrong AWS account; expected $ACCOUNT_ID."
aws sts get-caller-identity --output json

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export AWS_DEFAULT_REGION="$REGION"

printf '\n=== Verify Supabase OIDC discovery and JWKS ===\n'
curl -fsS --max-time 15 "${OIDC_ISSUER}/.well-known/openid-configuration" -o "$TMP/discovery.json" || fail "Supabase OIDC discovery is not reachable."
jq -e --arg issuer "$OIDC_ISSUER" '
  .issuer == $issuer and
  (.jwks_uri | type == "string" and startswith($issuer)) and
  (.id_token_signing_alg_values_supported | type == "array" and index("RS256") != null)
' "$TMP/discovery.json" >/dev/null || fail "OIDC discovery issuer/JWKS/RS256 metadata does not match the acceptance project."
JWKS_URI="$(jq -er '.jwks_uri' "$TMP/discovery.json")"
curl -fsS --max-time 15 "$JWKS_URI" -o "$TMP/jwks.json" || fail "Supabase JWKS is not reachable."
jq -e '(.keys | type == "array") and any(.keys[]; .kty == "RSA" and (.alg == null or .alg == "RS256") and (.use == null or .use == "sig") and (.kid | type == "string" and length > 0))' "$TMP/jwks.json" >/dev/null || fail "No RS256 RSA signing key is published by the acceptance JWKS. Activate an RSA 2048 RS256 signing key before continuing."

printf '\n=== Create or verify the dedicated OIDC provider ===\n'
if aws iam list-open-id-connect-providers --output json | jq -e --arg arn "$OIDC_PROVIDER_ARN" '.OpenIDConnectProviderList | any(.[]; .Arn == $arn)' >/dev/null; then
  aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$OIDC_PROVIDER_ARN" > "$TMP/provider.json"
else
  aws iam create-open-id-connect-provider --url "$OIDC_ISSUER" --client-id-list "$OIDC_AUDIENCE" > "$TMP/provider-create.json" || fail "Could not create the dedicated Supabase OIDC provider."
  aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$OIDC_PROVIDER_ARN" > "$TMP/provider.json"
fi
jq -e --arg url "$OIDC_PROVIDER_PATH" --arg audience "$OIDC_AUDIENCE" '
  .Url == $url and (.ClientIDList == [$audience])
' "$TMP/provider.json" >/dev/null || fail "Existing OIDC provider URL/audience is not the exact dedicated acceptance configuration."

printf '\n=== Build exact runtime role trust ===\n'
jq -n \
  --arg provider "$OIDC_PROVIDER_ARN" \
  --arg prefix "$OIDC_CLAIM_PREFIX" \
  --arg audience "$OIDC_AUDIENCE" \
  --arg subject "$SUBJECT_ID" \
  '{Version:"2012-10-17",Statement:[{Effect:"Allow",Principal:{Federated:$provider},Action:"sts:AssumeRoleWithWebIdentity",Condition:{StringEquals:{($prefix+":aud"):$audience,($prefix+":sub"):$subject}}}]}' > "$TMP/trust.json"
jq -S . "$TMP/trust.json" > "$TMP/trust.normalized.json"

if aws iam get-role --role-name "$ROLE_NAME" > "$TMP/role-before.json" 2> "$TMP/role-before.err"; then
  jq -S '.Role.AssumeRolePolicyDocument' "$TMP/role-before.json" > "$TMP/trust-existing.normalized.json"
  diff -u "$TMP/trust.normalized.json" "$TMP/trust-existing.normalized.json" >/dev/null || fail "Runtime role already exists with a different trust policy; refusing to replace it."
  [[ "$(jq -r '.Role.MaxSessionDuration' "$TMP/role-before.json")" -ge 900 ]] || fail "Runtime role maximum session duration is below 900 seconds."
else
  grep -q 'NoSuchEntity' "$TMP/role-before.err" || fail "Could not safely determine whether the runtime role exists."
  aws iam create-role --role-name "$ROLE_NAME" --assume-role-policy-document "file://$TMP/trust.json" --max-session-duration 3600 > "$TMP/role-create.json" || fail "Could not create the dedicated runtime role."
fi

printf '\n=== Enforce exact one-action Lambda invoke policy ===\n'
aws iam list-attached-role-policies --role-name "$ROLE_NAME" > "$TMP/managed.json"
jq -e '(.AttachedPolicies // []) | length == 0' "$TMP/managed.json" >/dev/null || fail "Runtime role has managed policies; refusing to widen or rewrite it."
aws iam list-role-policies --role-name "$ROLE_NAME" > "$TMP/inline-names.json"
jq -e --arg name "$POLICY_NAME" '(.PolicyNames // []) | length <= 1 and (length == 0 or .[0] == $name)' "$TMP/inline-names.json" >/dev/null || fail "Runtime role has unexpected inline policies."

POLICY_REF="d37e86bc7b444e36c369a3a4f7ee2542c0c62f5d"
POLICY_URL="https://raw.githubusercontent.com/HamUniversal/Einsteinminds/${POLICY_REF}/aws/lambda/r42-recovery-worker/runtime-invoke-policy.json"
POLICY_FILE="$TMP/runtime-invoke-policy.json"
curl -fsSL --max-time 20 "$POLICY_URL" -o "$POLICY_FILE" || fail "Pinned reviewed runtime invoke policy could not be downloaded."
[[ -s "$POLICY_FILE" ]] || fail "Reviewed runtime invoke policy is missing."
jq -e --arg arn "$FUNCTION_ARN" '
  .Version == "2012-10-17" and
  (.Statement | length == 1) and
  .Statement[0].Effect == "Allow" and
  .Statement[0].Action == ["lambda:InvokeFunction"] and
  .Statement[0].Resource == $arn
' "$POLICY_FILE" >/dev/null || fail "Runtime policy file differs from the reviewed one-function invoke contract."

if jq -e --arg name "$POLICY_NAME" '(.PolicyNames // []) | index($name) != null' "$TMP/inline-names.json" >/dev/null; then
  aws iam get-role-policy --role-name "$ROLE_NAME" --policy-name "$POLICY_NAME" > "$TMP/policy-before.json"
  jq -S '.PolicyDocument' "$TMP/policy-before.json" > "$TMP/policy-before.normalized.json"
  jq -S . "$POLICY_FILE" > "$TMP/policy-expected.normalized.json"
  diff -u "$TMP/policy-expected.normalized.json" "$TMP/policy-before.normalized.json" >/dev/null || fail "Existing runtime inline policy differs from the reviewed invoke-only policy."
else
  aws iam put-role-policy --role-name "$ROLE_NAME" --policy-name "$POLICY_NAME" --policy-document "file://$POLICY_FILE" || fail "Could not install the exact Lambda invoke policy."
fi

printf '\n=== Read back and verify runtime role ===\n'
aws iam get-role --role-name "$ROLE_NAME" > "$TMP/role-after.json"
jq -S '.Role.AssumeRolePolicyDocument' "$TMP/role-after.json" > "$TMP/trust-after.normalized.json"
diff -u "$TMP/trust.normalized.json" "$TMP/trust-after.normalized.json" >/dev/null || fail "Runtime role trust read-back mismatch."
aws iam list-attached-role-policies --role-name "$ROLE_NAME" > "$TMP/managed-after.json"
jq -e '(.AttachedPolicies // []) | length == 0' "$TMP/managed-after.json" >/dev/null || fail "Managed policy appeared on runtime role."
aws iam list-role-policies --role-name "$ROLE_NAME" > "$TMP/inline-after.json"
jq -e --arg name "$POLICY_NAME" '(.PolicyNames // []) == [$name]' "$TMP/inline-after.json" >/dev/null || fail "Runtime inline policy inventory is not exact."
aws iam get-role-policy --role-name "$ROLE_NAME" --policy-name "$POLICY_NAME" > "$TMP/policy-after.json"
jq -S '.PolicyDocument' "$TMP/policy-after.json" > "$TMP/policy-after.normalized.json"
diff -u "$TMP/policy-expected.normalized.json" "$TMP/policy-after.normalized.json" >/dev/null || fail "Runtime invoke policy read-back mismatch."

printf '\nPASS: dedicated Supabase acceptance OIDC provider verified.\n'
printf 'PASS: trust requires aud=%s and exact synthetic subject %s.\n' "$OIDC_AUDIENCE" "$SUBJECT_ID"
printf 'PASS: runtime role has no managed policies and exactly one Lambda InvokeFunction permission.\n'
printf 'Runtime role ARN: arn:aws:iam::%s:role/%s\n' "$ACCOUNT_ID" "$ROLE_NAME"
printf 'Scope: %s\n' "$FUNCTION_ARN"
printf 'Session duration requested by bridge: 900 seconds.\n'
printf 'No Lambda code/config, URL, trigger, schedule, S3 object or KMS key policy was changed.\n'
