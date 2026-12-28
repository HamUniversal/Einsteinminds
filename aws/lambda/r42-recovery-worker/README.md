# R42 staging recovery worker

## Scope

This Lambda is an isolated **synthetic-only tombstone sidecar publisher**. It is not the production account-deletion worker, does not claim account closure, and does not dispatch provider or PayPal tasks. It accepts only direct AWS Lambda invocations with:
- `mode: synthetic-only`
- `operation: publish_synthetic_tombstone`
- synthetic-only opaque references (`*_synth_*`)
- a valid v2 tombstone envelope with all 22 category dispositions

It currently writes plaintext JSON bytes under `staging/synthetic/` in the dedicated R42 recovery bucket. S3 bucket default SSE-KMS and 30-day COMPLIANCE retention are verified by AWS readback, and the handler reads the object back to verify bytes/checksum. The current worker does **not** meet the Supabase tombstone bridge contract: it does not use AES-256-GCM data-key encryption, the `staging/tombstones/` prefix, per-object retention beyond the 30-day bucket default, or return an S3 VersionId. Do not route outbox tombstone work to this version.

The handler has no HTTP endpoint, Function URL, event source mapping or schedule, and the Lambda has no resource-based invocation permission. It makes no Supabase, Auth, PayPal or other provider calls and performs no learner deletion. AWS Console inspection on 29 December 2026 confirmed the execution role has no direct `kms:GenerateDataKey` / `kms:Decrypt` grant; an updated application-level encryption design must add only minimum scoped KMS and Object Lock permissions. The worker role's permissions are scoped to the exact Lambda function ARN through `lambda:SourceFunctionArn`.

## Test and deploy

Run the synthetic tests from repository root:

```bash
node scripts/test-r42-recovery-worker.mjs
node --check aws/lambda/r42-recovery-worker/index.mjs
node --check aws/lambda/r42-recovery-worker/worker.mjs
```

For the one-time staging smoke deployment, sign into AWS CloudShell in account `809379394707`, region `us-west-2`, check out this branch, and run:

```bash
bash aws/lambda/r42-recovery-worker/deploy-staging.sh
```

The deployment script performs read-only preflight checks on the account, bucket, role trust, exact inline policy and CloudWatch retention. It stops if the Lambda name already exists or any policy differs. It creates the function without a Function URL or trigger and invokes it once using a generated synthetic fixture. The S3 test object is immutable under the 30-day COMPLIANCE default.

## Not yet implemented

This isolated smoke worker is not yet connected to the Supabase account-closure outbox, the restore replay worker, real tombstone records or any learner lifecycle endpoint. Such integration requires a separately authenticated invocation bridge and explicit provider/backup-retention evidence. Production remains unchanged; account export remains unavailable.