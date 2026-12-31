import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => JSON.parse(fs.readFileSync(path, "utf8"));
const execution = read("aws/lambda/r42-recovery-worker/role-policy.staging.json");
const deploy = read("aws/lambda/r42-recovery-worker/deploy-role-policy.staging.json");
const trust = read("aws/lambda/r42-recovery-worker/deploy-role-trust.staging.json");
const iamSetup = fs.readFileSync("aws/lambda/r42-recovery-worker/configure-staging-iam.sh", "utf8");
const deployWorkflow = fs.readFileSync(".github/workflows/deploy-r42-recovery-bridge.yml", "utf8");
const deployScript = fs.readFileSync("aws/lambda/r42-recovery-worker/update-staging-bridge.sh", "utf8");
assert.ok(deployScript.includes("Object SHA-256:"), "deployment smoke script must report the stored object SHA");
assert.equal(deployScript.includes('"$ACTUAL_SHA"'), false, "deployment smoke script must not reference an undefined SHA variable");
assert.equal(deployScript.includes('"$EXPECTED_SHA"'), true, "deployment smoke script must print the captured object SHA");
assert.ok(deployScript.includes("EXPECTED_CODE_SHA"), "deployment script must bind the update response CodeSha256");
assert.ok(deployScript.includes("LastUpdateStatus"), "deployment script must verify Lambda update completion");
assert.ok(deployScript.includes("for attempt in {1..60}"), "deployment script must bound configuration polling");
assert.equal(deployScript.includes("wait function-updated-v2"), false, "deployment script must not invoke the GetFunction-based waiter");
assert.match(iamSetup, /DEPLOY_ROLE="EinsteinMindsR42BridgeDeployRole"/);
assert.ok(
  iamSetup.includes('LEGACY_SUBJECT="repo:HamUniversal/Einsteinminds:ref:refs/heads/deploy/r42-recovery-bridge-20261229"'),
  "IAM migration must recognize only the previously installed exact name-based trust",
);
assert.ok(iamSetup.includes("update-assume-role-policy"));
assert.ok(iamSetup.includes('DEPLOY_TRUST_STATE="legacy"'));
assert.match(iamSetup, /POLICY_REF="e010c01b99c972d8afd389f3fe5a83093e6221e1"/);
assert.equal(iamSetup.includes("4b93fd04ece787b1bbf8c61363f0c79bd8ccb7d7"), false);
assert.match(
  deployWorkflow,
  /AWS_ROLE_ARN:\s*arn:aws:iam::809379394707:role\/EinsteinMindsR42BridgeDeployRole/,
  "deployment workflow must assume the dedicated recovery bridge IAM role",
);
assert.match(
  iamSetup,
  /RAW_BASE="https:\/\/raw\.githubusercontent\.com\/HamUniversal\/Einsteinminds\/\$\{POLICY_REF\}\/aws\/lambda\/r42-recovery-worker"/,
  "IAM setup must expand the pinned policy commit in the raw GitHub URL",
);
assert.equal(iamSetup.includes("\\${POLICY_REF}"), false, "IAM setup must not escape the pinned policy variable");

assert.equal(execution.Statement.length, 4);
assert.equal(deploy.Statement.length, 1);
assert.equal(trust.Statement.length, 1);

const exactLambda = "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker";
const exactBucket = "arn:aws:s3:::einsteinminds-r42-recovery-809379394707-us-west-2/staging/tombstones/*";
const exactKey = "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c";

const deployStatement = deploy.Statement[0];
assert.equal(deployStatement.Resource, exactLambda);
assert.deepEqual(new Set(deployStatement.Action), new Set([
  "lambda:GetFunctionConfiguration", "lambda:GetPolicy",
  "lambda:GetFunctionUrlConfig", "lambda:UpdateFunctionCode", "lambda:InvokeFunction",
]));
assert.equal(deployStatement.Effect, "Allow");
assert.notEqual(deployStatement.Resource, "*");
const serializedDeploy = JSON.stringify(deploy);
for (const forbidden of [
  "iam:", "s3:", "kms:", "lambda:*", "lambda:AddPermission",
  "lambda:CreateFunction", "lambda:CreateFunctionUrlConfig",
  "lambda:UpdateFunctionConfiguration",
]) {
  assert.equal(serializedDeploy.includes(forbidden), false, "unexpected deployment permission: " + forbidden);
}

assert.equal(trust.Statement[0].Principal.Federated, "arn:aws:iam::809379394707:oidc-provider/token.actions.githubusercontent.com");
assert.equal(trust.Statement[0].Action, "sts:AssumeRoleWithWebIdentity");
assert.deepEqual(trust.Statement[0].Condition.StringEquals, {
  "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
  "token.actions.githubusercontent.com:sub": "repo:HamUniversal@328241045/Einsteinminds@1453784037:ref:refs/heads/deploy/r42-recovery-bridge-20261229",
});

const s3 = execution.Statement.find(s => s.Sid === "ReadWriteOnlyVersionedStagingTombstones");
assert.equal(s3.Resource, exactBucket);
assert.equal(s3.Condition.ArnEquals["lambda:SourceFunctionArn"], exactLambda);
const directKms = execution.Statement.find(s => s.Sid === "GenerateAndDecryptOnlyAcceptanceEnvelopeDataKeys");
assert.equal(directKms.Resource, exactKey);
assert.equal(directKms.Condition.StringEquals["kms:EncryptionContext:purpose"], "einsteinminds-r42-tombstone-sidecar-v1");
assert.equal(directKms.Condition.StringEquals["kms:EncryptionContext:environment"], "acceptance");

console.log("PASS: deploy role is limited to the one Lambda; OIDC trust is branch-bound; execution role is independently limited to exact S3 prefix and KMS contexts.");
