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
    R42_AWS_OIDC_SUBJECT: "0bc9586a-2981-4b2e-9659-bcfc3af2d766",
    ...envOverrides,
  };
  const env = name => values[name];
  const handler = createAccountClosureAwsBridgeHandler({
    env,
    verifyClosureIdentity: async input => {
      counters.identity = (counters.identity || 0) + 1;
      assert.equal(input.closureId.startsWith("clo_"), true);
      assert.equal(input.subjectRef.startsWith("sub_"), true);
      return input.authUserId === subject;
    },
    mintAwsBrokerToken: async input => {
      counters.mint = (counters.mint || 0) + 1;
      assert.equal(input.issuer, "https://www.einsteinminds.com");
      assert.equal(input.audience, "r42-acceptance-bridge");
      assert.equal(input.subject, "0bc9586a-2981-4b2e-9659-bcfc3af2d766");
      assert.equal(input.lifetimeSeconds, 300);
      return "synthetic-broker-token-" + "x".repeat(100);
    },
    assumeRoleWithWebIdentity: async input => {
      counters.assume = (counters.assume || 0) + 1;
      assert.equal(input.roleArn, "arn:aws:iam::809379394707:role/EinsteinMindsR42BridgeRuntimeRole");
      assert.equal(input.durationSeconds, 900);
      assert.equal(typeof input.roleSessionName, "string");
      assert.equal(input.webIdentityToken, "synthetic-broker-token-" + "x".repeat(100));
      assert.notEqual(input.webIdentityToken, token);
      return credentials;
    },
    invokeRecoveryWorker: async input => {
      counters.invoke = (counters.invoke || 0) + 1;
      assert.equal(input.functionArn, "arn:aws:lambda:us-west-2:809379394707:function:einsteinminds-r42-recovery-worker");
      assert.equal(input.event.mode, "synthetic-only");
      assert.equal(input.event.operation, "publish_synthetic_tombstone");
      assert.match(input.event.envelope.tombstoneRef, /^tmb_synth_[A-Za-z0-9_-]{12,96}$/);
      return { statusCode: 200, functionError: null, payload: result };
    },
    completeTombstonePublish: async input => {
      counters.persist = (counters.persist || 0) + 1;
      assert.match(input.closureId, /^clo_[A-Za-z0-9_-]{12,96}$/);
      assert.equal(input.outboxId, "out_1234567890abcdef");
      assert.equal(input.expectedVersion, 7);
      assert.equal(input.workerRef, "worker_1234567890abcdef");
      assert.equal(input.subjectRef, input.evidenceBody.subjectRef);
      assert.match(input.tombstoneRef, /^tmb_synth_[A-Za-z0-9_-]{12,96}$/);
      assert.equal(input.evidenceBody.provider, "aws-s3-object-lock");
      assert.equal(input.evidenceBody.closureRef, input.closureId);
      assert.equal(input.evidenceBody.payloadSha256, "e".repeat(64));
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
    payloadSha256: "e".repeat(64),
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
assert.deepEqual(counters, { identity: 1, mint: 1, assume: 1, invoke: 1, persist: 1 });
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
assert.equal(wrongSubject.status, 403);
assert.equal(wrongSubjectCounters.identity, 1);
assert.equal(wrongSubjectCounters.mint, undefined);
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

// An explicit no-preclosure-backups attestation is permitted by the
// database-gated payload. It still requires inventory evidence and all 22
// category evidence references.
const noSnapshotEnvelope = await createTombstoneEnvelopeV2({
  tombstoneRef: ref("tmb", "no-snapshot-0123"),
  closureRef: "clo_no_snapshot_0123456789",
  subjectRef: "sub_no_snapshot_0123456789",
  closureEpoch: 2,
  policyVersion: "1.1.0",
  createdAt: iso(now.getTime() - 60_000),
  retention: {
    verified: true,
    retentionUntil: iso(now.getTime() + 40 * 24 * 60 * 60 * 1000),
    bufferDays: 30,
    inventoryEvidenceRef: "evd_no_snapshot_0123456789",
    backupSnapshotRefs: [],
  },
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions,
});
const noSnapshotCounters = {};
const noSnapshotResponse = await makeHandler({
  counters: noSnapshotCounters,
  result: workerResult({
    objectKey: "staging/tombstones/" + noSnapshotEnvelope.tombstoneRef + ".json",
  }),
})(request({
  closureId: noSnapshotEnvelope.closureRef,
  envelope: noSnapshotEnvelope,
}));
assert.equal(noSnapshotResponse.status, 200);
const noSnapshotBody = await noSnapshotResponse.json();
assert.equal(noSnapshotBody.ok, true);
assert.equal(noSnapshotBody.databaseReceipt.verified, true);
assert.deepEqual(noSnapshotCounters, { identity: 1, mint: 1, assume: 1, invoke: 1, persist: 1 });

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

console.log("PASS: R42 bridge binds a confirmed synthetic Auth user to the exact closure, mints a 5-minute broker JWT for AWS STS, assumes a 15-minute exact Lambda role, and rejects incomplete storage evidence.");
console.log("PASS: runtime IAM policy is one action on one Lambda; no static AWS credentials are included.");
