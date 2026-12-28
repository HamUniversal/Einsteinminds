import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => JSON.parse(fs.readFileSync(path, "utf8"));
const execution = read("aws/lambda/r42-recovery-worker/role-policy.staging.json");
const deploy = read("aws/lambda/r42-recovery-worker/deploy-role-policy.staging.json");
const trust = read("aws/lambda/r42-recovery-worker/deploy-role-trust.staging.json");

assert.equal(execution.Statement.length, 4);
assert.equal(deploy.Statement.length, 4);
assert.equal(trust.Statement.length, 1);
const exactLambda = "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker";
const exactRole = "arn:aws:iam::809379394707:role/EinsteinMindsR42RecoveryWorkerRole";
const exactBucket = "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2/staging/tombstones/*";
const exactKey = "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";

assert.equal(deploy.Statement[0].Resource, exactLambda);
assert.equal(deploy.Statement[1].Resource, exactRole);
assert.equal(deploy.Statement[2].Resource, exactBucket);
assert.deepEqual(new Set(deploy.Statement[0].Action), new Set([
  "lambda:GetFunction", "lambda:GetFunctionConfiguration", "lambda:GetPolicy",
  "lambda:GetFunctionUrlConfig", "lambda:ListEventSourceMappings",
  "lambda:UpdateFunctionCode", "lambda:InvokeFunction",
]));
assert.deepEqual(new Set(deploy.Statement[1].Action), new Set([
  "iam:GetRole", "iam:ListAttachedRolePolicies", "iam:ListRolePolicies", "iam:GetRolePolicy",
]));
assert.deepEqual(new Set(deploy.Statement[2].Action), new Set(["s3:GetObjectVersion", "s3:GetObjectRetention"]));
assert.equal(deploy.Statement[2].Resource, "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2");
assert.deepEqual(new Set(deploy.Statement[2].Action), new Set([
  "s3:GetBucketPublicAccessBlock", "s3:GetBucketOwnershipControls",
  "s3:GetBucketVersioning", "s3:GetBucketObjectLockConfiguration",
  "s3:GetEncryptionConfiguration",
]));
assert.equal(deploy.Statement[3].Resource, exactBucket);
assert.deepEqual(new Set(deploy.Statement[3].Action), new Set(["s3:GetObjectVersion", "s3:GetObjectRetention"]));
for (const statement of deploy.Statement) {
  assert.equal(statement.Effect, "Allow");
  assert.notEqual(statement.Resource, "*");
}
const serializedDeploy = JSON.stringify(deploy);
for (const forbidden of ["iam:PassRole", "iam:PutRolePolicy", "iam:CreateRole", "s3:*", "kms:*", "lambda:*", "lambda:AddPermission", "lambda:CreateFunction", "lambda:CreateFunctionUrlConfig"]) {
  assert.equal(serializedDeploy.includes(forbidden), false, "unexpected deployment permission: " + forbidden);
}

assert.equal(trust.Statement[0].Principal.Federated, "arn:aws:iam::809379394707:oidc-provider/token.actions.githubusercontent.com");
assert.equal(trust.Statement[0].Action, "sts:AssumeRoleWithWebIdentity");
assert.deepEqual(trust.Statement[0].Condition.StringEquals, {
  "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
  "token.actions.githubusercontent.com:sub": "repo:HamUniversal/Einsteinminds:ref:refs/heads/deploy/r42-recovery-bridge-20261229",
});

const s3Statement = execution.Statement.find(s => s.Sid === "ReadWriteOnlyVersionedStagingTombstones");
assert.equal(s3Statement.Resource, exactBucket);
assert.equal(s3Statement.Condition.ArnEquals["lambda:SourceFunctionArn"], exactLambda);
const directKms = execution.Statement.find(s => s.Sid === "GenerateAndDecryptOnlyAcceptanceEnvelopeDataKeys");
assert.equal(directKms.Resource, exactKey);
assert.equal(directKms.Condition.StringEquals["kms:EncryptionContext:purpose"], "einsteinminds-r42-tombstone-sidecar-v1");
assert.equal(directKms.Condition.StringEquals["kms:EncryptionContext:environment"], "acceptance");

console.log("PASS: execution, deployment and OIDC trust policies are least-privilege and pinned to exact AWS resources, encryption context and repository branch.");
