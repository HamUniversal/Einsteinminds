# R42 staging recovery worker deployment record — 29 December 2026

## Scope

This branch-push record triggers only `.github/workflows/deploy-r42-recovery-bridge.yml` on the exact branch `deploy/r42-recovery-bridge-20261229`. The workflow assumes the branch-pinned GitHub OIDC role `EinsteinMindsR42BridgeDeployRole` in AWS account `809379394707`, region `us-west-2`.

## Intended operation

- Update code only on the existing Lambda `einsteinminds-r42-recovery-worker`.
- Keep the existing execution role, environment, runtime, handler, timeout, architecture and private invocation model.
- Refuse deployment if a Function URL or Lambda resource-based invoke policy exists, or if the existing Lambda identity/configuration differs from the exact staging contract.
- Invoke the updated worker once with a generated synthetic v2 tombstone envelope containing 22 `not_applicable` category dispositions, opaque random references and no personal data.
- Verify the encrypted sidecar, exact S3 VersionId, SHA-256 hashes, KMS encryption, authenticated read-back and COMPLIANCE retention.
- The synthetic sidecar is written only below `s3://einsteinminds-r42-recovery-809379394707-us-west-2/staging/tombstones/` and is intentionally immutable for its 45-day envelope retention period.

## Explicit exclusions

No production Lambda, production database, real learner record, provider API, Auth deletion, IAM policy, KMS policy, S3 bucket policy, function URL, event source mapping, trigger or schedule is changed by the deployment script. The GitHub deployment identity has no S3 or KMS permission; those operations remain confined to the existing Lambda execution role.

This record authorizes no outbox integration and does not enable production account closure or learner export.
