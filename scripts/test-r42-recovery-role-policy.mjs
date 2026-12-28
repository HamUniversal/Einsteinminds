import assert from "node:assert/strict";
import fs from "node:fs";

const policy = JSON.parse(fs.readFileSync(
  "aws/lambda/r42-recovery-worker/role-policy.staging.json",
  "utf8",
));
assert.equal(policy.Version, "2012-10-17");
assert.equal(policy.Statement.length, 4);

const functionArn = "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker";
const bucketPrefix = "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2/staging/tombstones/*";
const keyArn = "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";
const statements = Object.fromEntries(policy.Statement.map(item => [item.Sid, item]));

const s3 = statements.ReadWriteOnlyVersionedStagingTombstones;
assert.deepEqual(new Set(s3.Action), new Set([
  "s3:GetObject", "s3:GetObjectVersion", "s3:GetObjectRetention",
  "s3:PutObject", "s3:PutObjectRetention",
]));
assert.equal(s3.Resource, bucketPrefix);
assert.equal(s3.Condition.ArnEquals["lambda:SourceFunctionArn"], functionArn);

const envelopeKms = statements.GenerateAndDecryptOnlyAcceptanceEnvelopeDataKeys;
assert.deepEqual(new Set(envelopeKms.Action), new Set(["kms:Decrypt", "kms:GenerateDataKey"]));
assert.equal(envelopeKms.Resource, keyArn);
assert.equal(
  envelopeKms.Condition.StringEquals["kms:EncryptionContext:purpose"],
  "einsteinminds-r42-tombstone-sidecar-v1",
);
assert.equal(envelopeKms.Condition.StringEquals["kms:EncryptionContext:environment"], "acceptance");
assert.equal(envelopeKms.Condition.ArnEquals["lambda:SourceFunctionArn"], functionArn);
assert.equal(envelopeKms.Condition.StringEquals["kms:ViaService"], undefined);

const s3Kms = statements.UseKmsOnlyForS3TombstoneAtRest;
assert.deepEqual(new Set(s3Kms.Action), new Set(["kms:Decrypt", "kms:GenerateDataKey"]));
assert.equal(s3Kms.Resource, keyArn);
assert.equal(s3Kms.Condition.StringEquals["kms:ViaService"], "s3.us-west-2.amazonaws.com");
assert.equal(
  s3Kms.Condition.StringLike["kms:EncryptionContext:aws:s3:arn"],
  "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2/staging/tombstones/*",
);
assert.equal(s3Kms.Condition.ArnEquals["lambda:SourceFunctionArn"], functionArn);

const logs = statements.WriteOnlyToDedicatedLambdaLogGroup;
assert.deepEqual(new Set(logs.Action), new Set(["logs:CreateLogStream", "logs:PutLogEvents"]));
assert.equal(
  logs.Resource,
  "arn:aws:logs:us-west-2:809379394707:log-group:/aws/lambda/einsteinminds-r42-recovery-worker:log-stream:*",
);
assert.equal(logs.Condition.ArnEquals["lambda:SourceFunctionArn"], functionArn);

const serialized = JSON.stringify(policy);
for (const forbidden of ["s3:*", "kms:*", "lambda:*", "iam:*", "s3:DeleteObject", "s3:ListBucket", "kms:CreateGrant"]) {
  assert.equal(serialized.includes(forbidden), false, "unexpected broad permission: " + forbidden);
}
for (const statement of policy.Statement) {
  assert.equal(statement.Effect, "Allow");
  assert.notEqual(statement.Resource, "*");
}

console.log("PASS: 4 least-privilege IAM statements; exact Lambda ARN, S3 prefix, KMS key, KMS encryption contexts, no public or destructive permissions.");
