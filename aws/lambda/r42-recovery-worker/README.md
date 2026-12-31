# R42 staging recovery worker

## Scope

This Lambda is an isolated **synthetic-only tombstone sidecar publisher**. It is not the production account-deletion worker, does not claim account closure, and does not dispatch provider or PayPal tasks. It accepts only direct AWS Lambda invocations with:
- `mode: synthetic-only`
- `operation: publish_synthetic_tombstone`
- synthetic-only opaque references (`*_synth_*`)
- a valid v2 tombstone envelope with all 22 category dispositions

The **current PR branch source** has been upgraded to write only `staging/tombstones/` objects. It uses KMS `GenerateDataKey` to wrap an AES-256 data key, encrypts the tombstone envelope using AES-256-GCM, sets explicit S3 COMPLIANCE retention through the envelope's retention horizon, requires the returned S3 VersionId, reads that exact object version back, decrypts it through KMS, authenticates the GCM tag and compares the restored envelope before reporting evidence. It continues to use S3 SSE-KMS as a second at-rest layer.

**Live AWS status is not yet updated:** the deployed Lambda still runs the earlier plaintext JSON implementation and must not be used for Supabase outbox tombstone tasks until the updated package and exact role policy are deployed and the synthetic smoke is independently passed.

The handler has no HTTP endpoint, Function URL, event source mapping or schedule, and the live Lambda currently has no resource-based invocation permission. The PR source makes no Supabase, Auth, PayPal or other provider calls and performs no learner deletion. The separate Supabase-to-AWS caller role remains unconfigured. AWS Console inspection on 29 December 2026 confirmed the execution role has no direct `kms:GenerateDataKey` / `kms:Decrypt` grant; an updated application-level encryption design must add only minimum scoped KMS and Object Lock permissions. The worker role's permissions are scoped to the exact Lambda function ARN through `lambda:SourceFunctionArn`.

## Test and deploy

Run the synthetic tests from repository root:

```bash
node scripts/test-r42-recovery-worker.mjs
node scripts/test-r42-recovery-role-policy.mjs
node scripts/test-r42-recovery-deploy-policies.mjs
node scripts/test-r42-tombstone-storage-bridge.mjs
node --check aws/lambda/r42-recovery-worker/index.mjs
node --check aws/lambda/r42-recovery-worker/worker.mjs
```

The original `deploy-staging.sh` is only for a function that does not yet exist. The existing Lambda must be upgraded with the new exact-policy preflight and versioned encrypted smoke path:

```bash
bash aws/lambda/r42-recovery-worker/update-staging-bridge.sh
```

That update script does not change IAM. It stops unless the role already matches `role-policy.staging.json`, the Lambda remains synthetic-only and private, and the S3 bucket remains versioned, private, SSE-KMS and Object Lock protected. If the exact role policy is absent, install that reviewed JSON on the Lambda execution role first. The script updates only the existing function code, then invokes one 45-day synthetic fixture and independently reads back the exact S3 VersionId. It creates no Function URL, resource policy, trigger or schedule.

The deployment script performs read-only preflight checks on the account, bucket, role trust, exact inline policy and CloudWatch retention. It stops if the Lambda name already exists or any policy differs. It creates the function without a Function URL or trigger and invokes it once using a generated synthetic fixture. The S3 test object is immutable under the 30-day COMPLIANCE default.

## Not yet implemented

This isolated smoke worker is not yet connected to the Supabase account-closure outbox, the restore replay worker, real tombstone records or any learner lifecycle endpoint. Such integration requires a separately authenticated invocation bridge and explicit provider/backup-retention evidence. Production remains unchanged; account export remains unavailable.

## Short-lived deployment identity

The dedicated IAM role `EinsteinMindsR42BridgeDeployRole` uses the GitHub OIDC contract defined in `deploy-role-trust.staging.json` and `deploy-role-policy.staging.json`. Its trust is pinned to `repo:HamUniversal@328241045/Einsteinminds@1453784037:ref:refs/heads/deploy/r42-recovery-bridge-20261229` (GitHub immutable subject claim); permissions are limited to `lambda:GetFunctionConfiguration`, `lambda:GetPolicy`, `lambda:GetFunctionUrlConfig`, `lambda:UpdateFunctionCode` and `lambda:InvokeFunction` on this one Lambda; no unused `lambda:GetFunction` permission is granted. It has no IAM, S3, KMS, role-passing, production, or broad wildcard permissions. The Lambda execution role separately holds the scoped S3/KMS permissions. It has no `iam:PassRole`, IAM write, Lambda permission/URL/trigger, KMS, S3 write, production or broad wildcard permissions. The repository workflow uses GitHub's short-lived OIDC token; it does not require permanent AWS access keys. The AWS IAM OIDC provider for `token.actions.githubusercontent.com` and audience `sts.amazonaws.com` was created. The CloudShell setup script preflights the prior exact trust and inline policies, migrates only the dedicated deploy role to this immutable subject, then reads back both roles' policies and the new trust before the deployment branch is pushed.
