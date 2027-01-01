# Einstein Minds production Supabase backup automation

Status: implementation candidate; manual-only; not enabled in production.

## Safety boundary

The workflow is deliberately workflow_dispatch-only and refuses to run unless the repository is HamUniversal/Einsteinminds and the ref is main. It does not deploy website code, mutate the Supabase database, or invoke the existing R42 tombstone Lambda. It captures a logical Supabase package, encrypts it with an AWS KMS-generated AES-256 data key, writes it to a separate S3 prefix, then reads back the exact S3 versions and verifies decryption and archive integrity.

The package includes sensitive Auth identity, credential-hash, MFA and session/refresh-token data. Treat both S3 objects and restored copies as restricted production data. Never print, attach, or commit plaintext backups or Supabase credentials.

## AWS resources

- Account: 809379394707
- Region: us-west-2
- Bucket: einsteinminds-r42-recovery-809379394707-us-west-2
- Destination: production/supabase/*
- KMS key: arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c
- New role to create: EinsteinMindsProductionBackupWriterRole
- Existing EinsteinMindsR42BridgeRuntimeRole and einsteinminds-r42-recovery-worker are synthetic tombstone-only. Do not broaden or repurpose them.

The bucket has versioning, SSE-KMS, Block Public Access and 30-day default COMPLIANCE Object Lock. There are currently no lifecycle or replication rules. This workflow relies on bucket default retention and does not shorten or override it. Without an approved lifecycle rule, old object versions will accumulate and AWS storage charges can grow.

## One-time AWS setup

In IAM, confirm an OIDC identity provider exists with provider URL https://token.actions.githubusercontent.com and audience sts.amazonaws.com. If it does not exist, create it.

Create IAM role EinsteinMindsProductionBackupWriterRole and use this trust policy:

~~~json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "GitHubActionsMainOnly",
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::809379394707:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:HamUniversal/Einsteinminds:ref:refs/heads/main"
      }
    }
  }]
}
~~~

Attach this inline permissions policy to the new role. It limits S3 access to the production/supabase prefix and KMS use to the exact client-side and S3 encryption contexts:

~~~json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListOnlyProductionBackupPrefix",
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2",
      "Condition": {
        "StringLike": {
          "s3:prefix": ["production/supabase", "production/supabase/*"]
        }
      }
    },
    {
      "Sid": "WriteAndReadProductionBackupObjects",
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:GetObjectVersion",
        "s3:GetObjectRetention"
      ],
      "Resource": "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2/production/supabase/*"
    },
    {
      "Sid": "EnvelopeDataKeyOnlyForProductionBackup",
      "Effect": "Allow",
      "Action": ["kms:GenerateDataKey", "kms:Decrypt"],
      "Resource": "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c",
      "Condition": {
        "StringEquals": {
          "kms:EncryptionContext:Purpose": "einsteinminds-production-backup-v1",
          "kms:EncryptionContext:Environment": "production"
        }
      }
    },
    {
      "Sid": "S3ManagedEncryptionOnlyForProductionBackupPrefix",
      "Effect": "Allow",
      "Action": ["kms:GenerateDataKey", "kms:Decrypt"],
      "Resource": "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c",
      "Condition": {
        "StringEquals": {
          "kms:ViaService": "s3.us-west-2.amazonaws.com"
        },
        "StringLike": {
          "kms:EncryptionContext:aws:s3:arn": "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2/production/supabase/*"
        }
      }
    }
  ]
}
~~~

The existing KMS key policy was read-only inspected and has the account-root delegation statement. Do not replace that policy with a role-only policy. Confirm that the key is an enabled symmetric encrypt/decrypt key before the first run.

Do not grant S3 or KMS access to the existing tombstone worker role. No access keys are needed; the workflow uses GitHub OIDC.

## GitHub repository secrets

Add two protected GitHub Actions repository secrets to HamUniversal/Einsteinminds:

- SUPABASE_SERVICE_ROLE_KEY: the production project's service-role secret. Enter it directly into GitHub's secret editor. Never paste it into ChatGPT, source files, issues, workflow YAML or logs.
- SUPABASE_DB_URL: the production project's Session Pooler PostgreSQL connection string. It must identify project fxxjainrhtdezyzbqynn; the backup script validates the host and pooler username.

The role ARN, project URL, bucket, prefix and KMS key are non-secret constants in the reviewed workflow/source.

## First run and release sequence

1. Review this source-only PR. It adds scripts, tests, documentation and a manual-only workflow; no frontend or production runtime path is touched.
2. After merge to main, add the two GitHub secrets and complete the AWS OIDC role setup above.
3. In GitHub Actions, run Production Supabase encrypted backup manually on main.
4. Inspect the Actions summary and S3 object versions. The workflow must verify SQL artifact presence, complete Storage object downloads, AES-256-GCM encryption, KMS-wrapped data key, exact S3 version IDs, SSE-KMS key identity, COMPLIANCE retention, byte-for-byte read-back, KMS decrypt and GZIP archive listing.

The workflow has no schedule yet. Do not add a daily schedule until the first uploaded package passes verification and a separate isolated restore rehearsal succeeds. Upload integrity is not restore success.

## Coverage gaps

This package is not a complete hosted platform image. It does not automatically capture:
- deployed Edge Function bundles from Supabase Management API. The captured functions folder is a Git repository snapshot and may not exactly match deployed versions;
- Supabase project secrets, API keys, Auth provider/SMTP settings, Realtime settings, scheduled jobs, Vault or full project configuration;
- Hostinger website files, Node.js runtime configuration, hosting databases, DNS/SSL state;
- external provider records such as PayPal, Groq, Cloudflare and OpenAI.

These require separate inventories and recovery procedures. The full platform restore gate remains open until an isolated restore verifies database, Auth, Storage object bytes/configuration, deployed functions/configuration and hosting. No live learner or account deletion test is part of this workflow.
