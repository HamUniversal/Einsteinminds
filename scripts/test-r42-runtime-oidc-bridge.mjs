import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ACCOUNT_CLOSURE_CATEGORY_KEYS_V2,
  createTombstoneEnvelopeV2,
} from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";
import {
  createAccountClosureAwsBridgeHandler,
} from "../supabase/functions/account-closure-aws-bridge-staging/_shared/account-closure-aws-bridge.mjs";

const projectRef = "vtxgzbpywzfsxuqrbcfn";
const subject = "12345678-1234-4123-8123-123456789abc";
const now = new Date();
const iso = value => new Date(value).toISOString();

const ref = (prefix, suffix = "0123456789ab") => prefix + "_synth_" + suffix;
const categoryDispositions = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map((category, i) => ({
  category,
  status: category === "shared_catalogue" ? "not_applicable" : "completed",
  evidenceRef: "evd_" + String(i + 1).padStart(16, "0"),
  retentionBasisCode: null,
  retentionUntil: null,
}));

const envelope = await createTombstoneEnvelopeV2({
  tombstoneRef: ref("tmb"),
  closureRef: "clo_1234567890abcdef",
  subjectRef: "sub_1234567890abcdef",
  closureEpoch: 1,
  policyVersion: "1.1.0",
  createdAt: iso(now.getTime() - 60_000),
  retention: {
    verified: true,
    retentionUntil: iso(now.getTime() + 40 * 24 * 60 * 60 * 1000),
    bufferDays: 30,
    inventoryEvidenceRef: "evd_9999999999999999",
    backupSnapshotRefs: ["snap_1234567890abcdef"],
  },
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions,
});

function jwt({ alg = "RS256", sub = subject, aud = "authenticated", iss = `https://${projectRef}.supabase.co/auth/v1`, role = "authenticated" } = {}) {
  const header = Buffer.from(JSON.stringify({ alg, kid: "test-rs256-kid" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss, aud, sub, role,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url");
  // The test injects STS; the production STS service verifies this signature.
  return header + "." + claims + ".synthetic-test-signature";
}

function workerResult(overrides = {}) {
  return {
    ok: true,
    mode: "synthetic-only",
    duplicate: false,
    provider: "aws-s3-object-lock",
    scope: "synthetic-staging-only",
    region: "us-west-2",
    bucketName: "einsteinminds-r42-recovery-809379394707-us-west-2",
    objectKey: `staging/tombstones/${envelope.tombstoneRef}.json`,
    objectVersionId: "synthetic-version-001",
    encryptionAlgorithm: "AES-256-GCM",
    encryptionKeyRef: "arn:aws:kms:us-west-2:809379394707:key/f4c43cbf-4a28-4aec-add5-0f112778360c",
    ciphertextSha256: "a".repeat(64),
    envelopeSha256: "b".repeat(64),
    objectSha256: "c".repeat(64),
    immutableStorageVerified: true,
    readbackVerified: true,
    objectLockMode: "COMPLIANCE",
    retentionUntil: envelope.retentionUntil,
    categoryCount: 22,
    personalDataFieldsStored: 0,
    providerCalls: 0,
    authDeletionCalls: 0,
    ...overrides,
  };
}

function makeHandler({
  token = jwt(),
  credentials = {
    accessKeyId: "ASIA_SYNTHETIC",
    secretAccessKey: "synthetic-secret",
    sessionToken: "synthetic-session",
    expiration: new Date(Date.now() + 900_000),
  },
  result = workerResult(),
  envOverrides = {},
  counters = {},
} = {}) {
  const values = {
    SUPABASE_URL: `https://${projectRef}.supabase.co`,
    R42_AWS_OIDC_SUBJECT: subject,
    ...envOverrides,
  };
  const env = name => values[name];
  const handler = createAccountClosureAwsBridgeHandler({
    env,
    assumeRoleWithWebIdentity: async input => {
      counters.assume = (counters.assume || 0) + 1;
      assert.equal(input.roleArn, "arn:aws:iam::809379394707:role/EinsteinMindsR42BridgeRuntimeRole");
      assert.equal(input.durationSeconds, 900);
      assert.equal(typeof input.roleSessionName, "string");
      assert.ok(input.webIdentityToken);
      return credentials;
    },
    invokeRecoveryWorker: async input => {
      counters.invoke = (counters.invoke || 0) + 1;
      assert.equal(input.functionArn, "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker");
      assert.equal(input.event.mode, "synthetic-only");
      assert.equal(input.event.operation, "publish_synthetic_tombstone");
      assert.equal(input.event.envelope.tombstoneRef, envelope.tombstoneRef);
      return { statusCode: 200, functionError: null, payload: result };
    },
    completeTombstonePublish: async input => {
      counters.persist = (counters.persist || 0) + 1;
      assert.equal(input.closureId, envelope.closureRef);
      assert.equal(input.outboxId, "out_1234567890abcdef");
      assert.equal(input.expectedVersion, 7);
      assert.equal(input.workerRef, "worker_1234567890abcdef");
      assert.equal(input.subjectRef, envelope.subjectRef);
      assert.equal(input.tombstoneRef, envelope.tombstoneRef);
      assert.equal(input.evidenceBody.provider, "aws-s3-object-lock");
      assert.equal(input.evidenceBody.closureRef, input.closureId);
      return {
        evidenceRef: "evd_1234567890abcdef",
        evidenceSha256: "d".repeat(64),
        tombstoneRef: input.tombstoneRef,
        verified: true,
        duplicate: false,
      };
    },
  });
  return handler;
}

function request(body = {}, token = jwt()) {
  const requestEnvelope = body?.envelope || envelope;
  const requestBody = {
    closureId: body?.closureId || requestEnvelope.closureRef,
    outboxId: "out_1234567890abcdef",
    outboxVersion: 7,
    workerRef: "worker_1234567890abcdef",
    action: "publish_synthetic_tombstone",
    requestId: "req_synth_0123456789ab",
    envelope: requestEnvelope,
    ...body,
  };
  return new Request("https://vtxgzbpywzfsxuqrbcfn.supabase.co/functions/v1/account-closure-aws-bridge-staging", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      apikey: "anon-test-key",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
  });
}

const counters = {};
const success = await makeHandler({ counters })(request(undefined, jwt()));
assert.equal(success.status, 200);
const successBody = await success.json();
assert.equal(successBody.ok, true);
assert.equal(successBody.result.provider, "aws-s3-object-lock");
assert.equal(successBody.result.immutableStorageVerified, true);
assert.equal(successBody.result.readbackVerified, true);
assert.equal(successBody.result.categoryCount, 22);
assert.equal(successBody.result.providerCalls, 0);
assert.equal(successBody.result.authDeletionCalls, 0);
assert.deepEqual(counters, { assume: 1, invoke: 1, persist: 1 });
assert.equal(successBody.databaseReceipt.evidenceRef, "evd_1234567890abcdef");
assert.equal(successBody.databaseReceipt.verified, true);

const unauthorizedCounters = {};
const unauthorizedHandler = makeHandler({ counters: unauthorizedCounters });
const unauthorized = await unauthorizedHandler(new Request("https://x", {
  method: "POST",
  headers: { Authorization: "Bearer wrong" },
  body: "{}",
}));
assert.equal(unauthorized.status, 401);
assert.deepEqual(unauthorizedCounters, {});

const wrongAlgCounters = {};
const wrongAlgToken = jwt({ alg: "HS256" });
const wrongAlg = await makeHandler({ token: wrongAlgToken, counters: wrongAlgCounters })(request(undefined, wrongAlgToken));
assert.equal(wrongAlg.status, 401);
assert.equal(wrongAlgCounters.assume, undefined);
assert.equal(wrongAlgCounters.invoke, undefined);

const wrongSubjectCounters = {};
const wrongSubjectToken = jwt({ sub: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
const wrongSubject = await makeHandler({ token: wrongSubjectToken, counters: wrongSubjectCounters })(request(undefined, wrongSubjectToken));
assert.equal(wrongSubject.status, 401);
assert.equal(wrongSubjectCounters.assume, undefined);

const wrongAudienceCounters = {};
const wrongAudienceToken = jwt({ aud: "other" });
const wrongAudience = await makeHandler({ token: wrongAudienceToken, counters: wrongAudienceCounters })(request(undefined, wrongAudienceToken));
assert.equal(wrongAudience.status, 401);
assert.equal(wrongAudienceCounters.assume, undefined);

const nonSynthetic = structuredClone(envelope);
nonSynthetic.subjectRef = "sub_real_person";
const nonSyntheticRequest = await makeHandler()(request({
  action: "publish_synthetic_tombstone",
  requestId: "req_synth_0123456789ab",
  envelope: nonSynthetic,
}));
assert.equal(nonSyntheticRequest.status, 400);
assert.equal((await nonSyntheticRequest.json()).error, "invalid_bridge_request");

const badStorageCounters = {};
const badStorage = await makeHandler({
  result: workerResult({ readbackVerified: false }),
  counters: badStorageCounters,
})(request());
assert.equal(badStorage.status, 502);
assert.equal(badStorageCounters.invoke, 1);

const badRetention = await makeHandler({
  result: workerResult({ retentionUntil: iso(now.getTime() + 2 * 24 * 60 * 60 * 1000) }),
})(request());
assert.equal(badRetention.status, 502);

const badAction = await makeHandler()(request({
  action: "delete_user",
  requestId: "req_synth_0123456789ab",
  envelope,
}));
assert.equal(badAction.status, 400);

const badBody = await makeHandler()(request({
  action: "publish_synthetic_tombstone",
  requestId: "req_synth_0123456789ab",
  envelope,
  injected: true,
}));
assert.equal(badBody.status, 400);

const noIdentityConfig = await makeHandler({
  envOverrides: { R42_AWS_OIDC_SUBJECT: "" },
})(request());
assert.equal(noIdentityConfig.status, 503);

// A correctly digested envelope with no snapshot references must fail closed
// before STS, with only a fixed stage label written to runtime logs.
const noSnapshotEnvelope = await createTombstoneEnvelopeV2({
  tombstoneRef: ref("tmb", "no-snapshot-0123"),
  closureRef: ref("clo", "no-snapshot-0123"),
  subjectRef: ref("sub", "no-snapshot-0123"),
  closureEpoch: 2,
  policyVersion: "1.1.0",
  createdAt: iso(now.getTime() - 60_000),
  retention: {
    verified: true,
    retentionUntil: iso(now.getTime() + 40 * 24 * 60 * 60 * 1000),
    bufferDays: 30,
    inventoryEvidenceRef: ref("evd", "no-snapshot-0123"),
    backupSnapshotRefs: [],
  },
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions,
});
const diagnosticRows = [];
const originalConsoleError = console.error;
console.error = (...args) => diagnosticRows.push(args.map(String).join(" "));
try {
  const preAwsCounters = {};
  const preAwsFailure = await makeHandler({ counters: preAwsCounters })(request({
    action: "publish_synthetic_tombstone",
    requestId: "req_synth_no_snapshot_0123",
    envelope: noSnapshotEnvelope,
  }));
  assert.equal(preAwsFailure.status, 502);
  assert.deepEqual(preAwsCounters, {});
  const diagnostic = diagnosticRows.map(row => JSON.parse(row)).find(
    row => row.event === "r42_bridge_internal_failure",
  );
  assert.deepEqual(diagnostic, {
    event: "r42_bridge_internal_failure",
    stage: "synthetic_envelope_assertion",
  });
} finally {
  console.error = originalConsoleError;
}

const policy = JSON.parse(fs.readFileSync("aws/lambda/r42-recovery-worker/runtime-invoke-policy.json", "utf8"));
assert.equal(policy.Statement.length, 1);
assert.deepEqual(policy.Statement[0].Action, ["lambda:InvokeFunction"]);
assert.equal(policy.Statement[0].Resource, "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker");
assert.equal(policy.Statement[0].Effect, "Allow");

const bootstrap = fs.readFileSync("aws/lambda/r42-recovery-worker/configure-runtime-oidc.sh", "utf8");
for (const marker of [
  "AssumeRoleWithWebIdentity",
  "PROJECT_REF=\"vtxgzbpywzfsxuqrbcfn\"",
  "OIDC_AUDIENCE=\"authenticated\"",
  "Runtime role already exists with a different trust policy",
  "list-attached-role-policies",
  "lambda:InvokeFunction",
  "No Lambda code/config, URL, trigger, schedule, S3 object or KMS key policy was changed.",
]) {
  assert.ok(bootstrap.includes(marker), "missing OIDC bootstrap guard: " + marker);
}
assert.equal(/lambda:GetFunction|lambda:UpdateFunctionCode|iam:PassRole|s3:PutObject|kms:Decrypt/.test(policy.Statement[0].Action.join(" ")), false);

console.log("PASS: R42 Supabase RS256 OIDC bridge authorizes only the exact synthetic Auth JWT, assumes a 15-minute exact Lambda role, validates synthetic envelopes, and rejects incomplete storage evidence.");
console.log("PASS: runtime IAM policy is one action on one Lambda; no static AWS credentials are included.");
