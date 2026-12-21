import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ACCOUNT_CLOSURE_POLICY_VERSION,
  createClosureRecord,
  transitionClosure,
  evaluateClosureReceipt,
  calculateTombstoneRetention,
  createTombstoneEnvelope,
  verifyTombstoneEnvelope,
  createClosureOutboxTask,
  claimClosureOutboxTask,
  settleClosureOutboxTask,
} from "../supabase/functions/_shared/account-closure-guardrails.mjs";

const architectureNote = fs.readFileSync(new URL("../docs/ACCOUNT_CLOSURE_GUARDRAILS_SOURCE_ONLY_2026-12-18.md", import.meta.url), "utf8");

const at = "2026-12-18T10:00:00.000Z";
const later = "2026-12-18T10:00:02.000Z";
const ref = (prefix, suffix = "000000000001") => prefix + "_" + suffix;
const hash = "a".repeat(64);
const evidence = ref("evd");
const actor = ref("actor");

const record = createClosureRecord({
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  idempotencyKeyHash: hash,
  policyVersion: ACCOUNT_CLOSURE_POLICY_VERSION,
  requestedAt: at,
});
assert.equal(record.state, "requested");
assert.equal(record.version, 1);
assert.equal(Object.hasOwn(record, "email"), false);
assert.throws(() => createClosureRecord({
  closureId: ref("clo", "000000000002"),
  subjectRef: ref("sub", "000000000002"),
  idempotencyKeyHash: hash,
  policyVersion: ACCOUNT_CLOSURE_POLICY_VERSION,
  requestedAt: at,
  email: "learner@example.invalid",
}), /unsupported fields/);
assert.throws(() => createClosureRecord({
  closureId: ref("clo", "000000000003"),
  subjectRef: ref("sub", "000000000003"),
  idempotencyKeyHash: hash,
  policyVersion: "unknown",
  requestedAt: at,
}), /unknown_account_closure_policy_version/);

const command = (sequence, toState, expectedVersion, extra = {}) => ({
  eventId: ref("evt", String(sequence).padStart(12, "0")),
  expectedVersion,
  toState,
  actorRef: actor,
  evidenceRef: evidence,
  occurredAt: at,
  ...extra,
});

assert.throws(() => transitionClosure(record, command(1, "billing_resolved", record.version)),
  /non_monotonic_or_skipped_closure_transition/);
assert.throws(() => transitionClosure(record, {
  eventId: ref("evt", "000000000098"),
  expectedVersion: record.version,
  toState: "verified",
  actorRef: actor,
  evidenceRef: evidence,
  occurredAt: at,
  reasonCode: "learner@example.invalid",
}), /normalized code/);

let current = record;
let moved = transitionClosure(current, command(1, "verified", record.version));
assert.equal(moved.record.state, "verified");
assert.equal(moved.record.version, 2);
assert.equal(moved.event.sequence, 2);
assert.equal(moved.compareAndSet.expectedVersion, 1);
current = moved.record;

const duplicate = transitionClosure(current, {
  eventId: ref("evt", "000000000001"),
  expectedVersion: 1,
  toState: "verified",
  actorRef: actor,
  evidenceRef: evidence,
  occurredAt: at,
});
assert.equal(duplicate.duplicate, true);
assert.equal(duplicate.record.version, 2);
assert.equal(duplicate.event, null);

assert.throws(() => transitionClosure(current, {
  eventId: ref("evt", "000000000099"),
  expectedVersion: 1,
  toState: "activity_frozen",
  actorRef: actor,
  evidenceRef: evidence,
  occurredAt: at,
}), /closure_version_conflict/);

// A blocked workflow can resume only to the exact saved phase with resolution evidence.
moved = transitionClosure(current, command(2, "blocked", current.version, { blockerCode: "provider_status_unavailable" }));
assert.equal(moved.record.state, "blocked");
assert.equal(moved.record.resumeState, "verified");
current = moved.record;
assert.throws(() => transitionClosure(current, {
  ...command(3, "activity_frozen", current.version),
  expectedVersion: current.version,
}), /blocked_closure_can_only_resume_its_saved_phase/);
moved = transitionClosure(current, {
  ...command(4, "verified", current.version),
  expectedVersion: current.version,
  resolutionRef: ref("evd", "000000000002"),
});
assert.equal(moved.record.state, "verified");
assert.equal(moved.record.resumeState, null);
current = moved.record;

// All ordinary transitions are sequential and versioned.
const nextStates = [
  "activity_frozen",
  "export_prepared",
  "billing_resolved",
  "primary_data_disposition",
  "processor_disposition_pending",
  "backup_expiry_pending",
];
let sequence = 5;
for (const state of nextStates) {
  moved = transitionClosure(current, {
    eventId: ref("evt", String(sequence).padStart(12, "0")),
    expectedVersion: current.version,
    toState: state,
    actorRef: actor,
    evidenceRef: ref("evd", String(sequence).padStart(12, "0")),
    occurredAt: at,
  });
  assert.equal(moved.record.state, state);
  assert.equal(moved.record.version, current.version + 1);
  current = moved.record;
  sequence++;
}

const assurance = {
  primaryDataDisposition: { verified: true, evidenceRef: ref("evd", "000000000011") },
  providerDisposition: { verified: true, evidenceRef: ref("evd", "000000000012") },
  logDisposition: { verified: true, evidenceRef: ref("evd", "000000000013") },
  backupExpiry: { verified: true, evidenceRef: ref("evd", "000000000014") },
  tombstoneReplay: { verified: true, evidenceRef: ref("evd", "000000000015") },
};
const requiredCategoryKeys = ["profile", "workspace", "paypal_billing"];
const completeDispositions = [
  { categoryKey: "profile", status: "completed", evidenceRef: ref("evd", "000000000021") },
  { categoryKey: "workspace", status: "completed", evidenceRef: ref("evd", "000000000022") },
  { categoryKey: "paypal_billing", status: "not_applicable", evidenceRef: ref("evd", "000000000023") },
];
const completed = evaluateClosureReceipt({
  requiredCategoryKeys,
  dispositions: completeDispositions,
  assurance,
  approvedRetentionBasisCodes: [],
});
assert.equal(completed.overallStatus, "completed");
assert.equal(completed.canClose, true);
assert.equal(completed.allDataErasedClaimAllowed, true);

const retained = evaluateClosureReceipt({
  requiredCategoryKeys,
  dispositions: [
    { categoryKey: "profile", status: "completed", evidenceRef: ref("evd", "000000000031") },
    { categoryKey: "workspace", status: "retained", evidenceRef: ref("evd", "000000000032"),
      retentionBasisCode: "approved_retention", retentionUntil: "2027-01-18T00:00:00.000Z" },
    { categoryKey: "paypal_billing", status: "not_applicable", evidenceRef: ref("evd", "000000000033") },
  ],
  assurance,
  approvedRetentionBasisCodes: ["approved_retention"],
});
assert.equal(retained.overallStatus, "completed_with_retention");
assert.equal(retained.canClose, true);
assert.equal(retained.allDataErasedClaimAllowed, false);

const missing = evaluateClosureReceipt({
  requiredCategoryKeys,
  dispositions: [completeDispositions[0]],
  assurance,
  approvedRetentionBasisCodes: [],
});
assert.equal(missing.overallStatus, "pending");
assert.equal(missing.canClose, false);
assert.deepEqual(missing.missingCategoryKeys, ["workspace", "paypal_billing"]);

const failed = evaluateClosureReceipt({
  requiredCategoryKeys,
  dispositions: [
    completeDispositions[0],
    { categoryKey: "workspace", status: "failed" },
    completeDispositions[2],
  ],
  assurance,
  approvedRetentionBasisCodes: [],
});
assert.equal(failed.overallStatus, "failed");
assert.equal(failed.canClose, false);

assert.throws(() => transitionClosure(current, {
  eventId: ref("evt", "000000000099"),
  expectedVersion: current.version,
  toState: "closed_with_receipt",
  actorRef: actor,
  evidenceRef: evidence,
  occurredAt: at,
  receiptRef: ref("rcpt"),
  completionGate: { canClose: false, overallStatus: "pending", allDataErasedClaimAllowed: false },
}), /closure_completion_gate_not_satisfied/);

const finalTransition = transitionClosure(current, {
  eventId: ref("evt", "000000000099"),
  expectedVersion: current.version,
  toState: "closed_with_receipt",
  actorRef: actor,
  evidenceRef: ref("evd", "000000000099"),
  occurredAt: at,
  receiptRef: ref("rcpt"),
  completionGate: completed,
});
assert.equal(finalTransition.record.state, "closed_with_receipt");
assert.equal(finalTransition.event.allDataErasedClaimAllowed, true);
assert.throws(() => transitionClosure(finalTransition.record, {
  eventId: ref("evt", "000000000100"),
  expectedVersion: finalTransition.record.version,
  toState: "failed",
  actorRef: actor,
  evidenceRef: evidence,
  occurredAt: at,
  reasonCode: "late_failure",
}), /closure_state_is_terminal/);

// A retained category may close with a scoped receipt, but never an all-erased claim.
const retainedRecord = createClosureRecord({
  closureId: ref("clo", "000000000101"),
  subjectRef: ref("sub", "000000000101"),
  idempotencyKeyHash: "b".repeat(64),
  policyVersion: ACCOUNT_CLOSURE_POLICY_VERSION,
  requestedAt: at,
});
const retainedClose = transitionClosure(
  Object.freeze({ ...retainedRecord, state: "backup_expiry_pending", version: 8 }),
  {
    eventId: ref("evt", "000000000101"),
    expectedVersion: 8,
    toState: "closed_with_receipt",
    actorRef: actor,
    evidenceRef: evidence,
    occurredAt: at,
    receiptRef: ref("rcpt", "000000000101"),
    completionGate: retained,
  },
);
assert.equal(retainedClose.record.state, "closed_with_receipt");
assert.equal(retainedClose.event.allDataErasedClaimAllowed, false);

// Outbox records contain references and digests, never provider payloads or secrets.
const task = createClosureOutboxTask({
  outboxId: ref("out"),
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  categoryKey: "paypal_billing",
  destination: "paypal_subscription_cancel",
  idempotencyKeyHash: hash,
  payloadRef: evidence,
  createdAt: at,
  maxAttempts: 3,
});
assert.equal(task.state, "pending");
assert.equal(task.attempts, 0);
assert.equal(Object.hasOwn(task, "payload"), false);
assert.throws(() => createClosureOutboxTask({
  outboxId: ref("out", "000000000002"),
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  categoryKey: "paypal_billing",
  destination: "paypal_subscription_cancel",
  idempotencyKeyHash: hash,
  payloadRef: evidence,
  createdAt: at,
  maxAttempts: 3,
  authorization: "Bearer do-not-store",
}), /unsupported fields/);
assert.throws(() => createClosureOutboxTask({
  outboxId: ref("out", "000000000003"),
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  categoryKey: "paypal_billing",
  destination: "unknown_provider",
  idempotencyKeyHash: hash,
  payloadRef: evidence,
  createdAt: at,
  maxAttempts: 3,
}), /unsupported_outbox_destination/);

const firstClaim = claimClosureOutboxTask(task, {
  workerRef: ref("worker"),
  expectedVersion: 1,
  now: at,
  leaseMilliseconds: 1000,
});
assert.equal(firstClaim.claimed, true);
assert.equal(firstClaim.task.attempts, 1);
assert.equal(firstClaim.task.version, 2);
assert.equal(firstClaim.compareAndSet.expectedVersion, 1);

const duplicateClaim = claimClosureOutboxTask(firstClaim.task, {
  workerRef: ref("worker", "000000000002"),
  expectedVersion: 2,
  now: "2026-12-18T10:00:00.500Z",
  leaseMilliseconds: 1000,
});
assert.equal(duplicateClaim.claimed, false);
assert.equal(duplicateClaim.reason, "lease_active");

const expiredLeaseClaim = claimClosureOutboxTask(firstClaim.task, {
  workerRef: ref("worker", "000000000002"),
  expectedVersion: 2,
  now: later,
  leaseMilliseconds: 1000,
});
assert.equal(expiredLeaseClaim.claimed, true);
assert.equal(expiredLeaseClaim.task.attempts, 2);
assert.throws(() => settleClosureOutboxTask(expiredLeaseClaim.task, {
  workerRef: ref("worker"),
  expectedVersion: 3,
  now: later,
  outcome: "processed",
}), /outbox_lease_not_owned_or_expired/);

const processed = settleClosureOutboxTask(expiredLeaseClaim.task, {
  workerRef: ref("worker", "000000000002"),
  expectedVersion: 3,
  now: "2026-12-18T10:00:02.500Z",
  outcome: "processed",
});
assert.equal(processed.task.state, "processed");
assert.equal(processed.task.leaseOwner, null);
assert.equal(processed.compareAndSet.expectedVersion, 3);
assert.equal(processed.compareAndSet.expectedLeaseOwner, ref("worker", "000000000002"));

const retryTask = createClosureOutboxTask({
  outboxId: ref("out", "000000000004"),
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  categoryKey: "processor_disposition",
  destination: "processor_disposition",
  idempotencyKeyHash: "c".repeat(64),
  payloadRef: ref("evd", "000000000004"),
  createdAt: at,
  maxAttempts: 3,
});
const retryClaim = claimClosureOutboxTask(retryTask, {
  workerRef: ref("worker", "000000000003"),
  expectedVersion: 1,
  now: at,
  leaseMilliseconds: 5000,
});
const retry = settleClosureOutboxTask(retryClaim.task, {
  workerRef: ref("worker", "000000000003"),
  expectedVersion: 2,
  now: "2026-12-18T10:00:01.000Z",
  outcome: "retryable_failure",
  nextAttemptAt: "2026-12-18T10:05:00.000Z",
  errorCode: "provider_timeout",
});
assert.equal(retry.task.state, "retryable_failure");
assert.equal(retry.task.lastErrorCode, "provider_timeout");
assert.equal(retry.compareAndSet.expectedVersion, 2);
assert.throws(() => settleClosureOutboxTask(retryClaim.task, {
  workerRef: ref("worker", "000000000003"),
  expectedVersion: 2,
  now: "2026-12-18T10:00:01.000Z",
  outcome: "retryable_failure",
  nextAttemptAt: "2026-12-18T10:04:00.000Z",
  errorCode: "provider_timeout",
  errorMessage: "raw provider response must never be persisted",
}), /unsupported fields/);

// Independent tombstone retention is fail-closed on any unknown backup expiry.
const retention = calculateTombstoneRetention({
  inventoryComplete: true,
  inventoryEvidenceRef: evidence,
  asOf: at,
  bufferDays: 30,
  noPreClosureBackupsAttested: false,
  preClosureBackups: [
    { snapshotRef: ref("snap"), expiresAt: "2027-01-01T00:00:00.000Z", expiryVerified: true },
    { snapshotRef: ref("snap", "000000000002"), expiresAt: "2027-01-03T00:00:00.000Z", expiryVerified: true },
  ],
});
assert.equal(retention.verified, true);
assert.equal(retention.retentionUntil, "2027-02-02T00:00:00.000Z");
assert.throws(() => calculateTombstoneRetention({
  inventoryComplete: true,
  inventoryEvidenceRef: evidence,
  asOf: at,
  bufferDays: 7,
  preClosureBackups: [],
}), /approved_tombstone_buffer_is_30_days/);
const unknownExpiry = calculateTombstoneRetention({
  inventoryComplete: true,
  inventoryEvidenceRef: evidence,
  asOf: at,
  bufferDays: 30,
  preClosureBackups: [
    { snapshotRef: ref("snap", "000000000003"), expiresAt: null, expiryVerified: false },
  ],
});
assert.equal(unknownExpiry.verified, false);
assert.equal(unknownExpiry.retentionUntil, null);

const emptyUnattested = calculateTombstoneRetention({
  inventoryComplete: true,
  inventoryEvidenceRef: evidence,
  asOf: at,
  bufferDays: 30,
  noPreClosureBackupsAttested: false,
  preClosureBackups: [],
});
assert.equal(emptyUnattested.verified, false);
assert.equal(emptyUnattested.reasonCode, "empty_backup_inventory_not_attested");

const emptyAttested = calculateTombstoneRetention({
  inventoryComplete: true,
  inventoryEvidenceRef: evidence,
  asOf: at,
  bufferDays: 30,
  noPreClosureBackupsAttested: true,
  preClosureBackups: [],
});
assert.equal(emptyAttested.verified, true);
assert.equal(emptyAttested.retentionUntil, "2027-01-17T10:00:00.000Z");

const envelope = await createTombstoneEnvelope({
  tombstoneId: ref("tmb"),
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  closureEpoch: 1,
  policyVersion: ACCOUNT_CLOSURE_POLICY_VERSION,
  createdAt: at,
  retention,
  categoryDispositionDigest: "d".repeat(64),
});
assert.equal(await verifyTombstoneEnvelope(envelope), true);
assert.equal(Object.hasOwn(envelope, "email"), false);
assert.equal(Object.hasOwn(envelope, "authUserId"), false);
const tampered = { ...envelope, retentionUntil: "2027-02-01T00:00:00.000Z" };
assert.equal(await verifyTombstoneEnvelope(tampered), false);
assert.equal(await verifyTombstoneEnvelope({ ...envelope, email: "raw@example.invalid" }), false);
await assert.rejects(() => createTombstoneEnvelope({
  tombstoneId: ref("tmb", "000000000002"),
  closureId: ref("clo"),
  subjectRef: ref("sub"),
  closureEpoch: 2,
  policyVersion: ACCOUNT_CLOSURE_POLICY_VERSION,
  createdAt: at,
  retention: unknownExpiry,
  categoryDispositionDigest: "e".repeat(64),
}), /independent_tombstone_retention_not_verified/);

// The helper must remain pure: no HTTP handler, provider, database or Auth deletion.
const source = fs.readFileSync(new URL("../supabase/functions/_shared/account-closure-guardrails.mjs", import.meta.url), "utf8");
assert.doesNotMatch(source, /Deno\.serve|fetch\s*\(|createClient|auth\.admin\.deleteUser/);

assert.match(architectureNote, /A real database adapter must perform the following atomically/);
assert.match(architectureNote, /independent, encrypted, append-only sidecar store/);
assert.match(architectureNote, /does not add a Supabase migration/);
assert.match(architectureNote, /\*\*not\*\* establish that account closure/);

console.log("Account-closure guardrails passed: monotonic transitions, fail-closed receipts, 30-day backup tombstone retention, opaque outbox leases and synthetic-only operation.");
