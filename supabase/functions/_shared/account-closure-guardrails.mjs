/**
 * Privacy-minimized account-closure orchestration guardrails.
 *
 * Pure source-only helpers. This module performs no database access, Auth
 * deletion, provider request, storage operation, or network call.
 *
 * A future persistence adapter MUST apply every returned state update with a
 * transactional compare-and-set on the expected version and unique event ID.
 * The helpers calculate safe transitions; they do not provide atomic storage.
 */

export const ACCOUNT_CLOSURE_POLICY_VERSION = "1.1.0";

export const ACCOUNT_CLOSURE_STATES = Object.freeze([
  "requested",
  "verified",
  "activity_frozen",
  "export_prepared",
  "billing_resolved",
  "primary_data_disposition",
  "processor_disposition_pending",
  "backup_expiry_pending",
  "closed_with_receipt",
  "blocked",
  "failed",
  "cancelled",
]);

export const ACCOUNT_CLOSURE_CATEGORY_STATES = Object.freeze([
  "completed",
  "pending",
  "retained",
  "not_applicable",
  "unverified",
  "failed",
]);

const PHASE_ORDER = Object.freeze([
  "requested",
  "verified",
  "activity_frozen",
  "export_prepared",
  "billing_resolved",
  "primary_data_disposition",
  "processor_disposition_pending",
  "backup_expiry_pending",
  "closed_with_receipt",
]);

const NEXT_PHASE = Object.freeze({
  requested: "verified",
  verified: "activity_frozen",
  activity_frozen: "export_prepared",
  export_prepared: "billing_resolved",
  billing_resolved: "primary_data_disposition",
  primary_data_disposition: "processor_disposition_pending",
  processor_disposition_pending: "backup_expiry_pending",
  backup_expiry_pending: "closed_with_receipt",
});

const OUTBOX_DESTINATIONS = new Set([
  "paypal_subscription_cancel",
  "processor_disposition",
  "log_disposition",
  "backup_inventory",
  "tombstone_publish",
  "completion_receipt",
]);

const ASSURANCE_KEYS = Object.freeze([
  "primaryDataDisposition",
  "providerDisposition",
  "logDisposition",
  "backupExpiry",
  "tombstoneReplay",
]);

const OPAQUE_REF = /^(?:clo|sub|actor|evt|evd|rcpt|out|snap|worker|tmb)_[a-zA-Z0-9_-]{12,96}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const SAFE_CODE = /^[a-z][a-z0-9_]{0,63}$/;
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertRecord(value, label) {
  if (!isRecord(value)) throw new TypeError(label + " must be an object");
}

function assertOnlyKeys(value, allowed, label) {
  const extras = Object.keys(value).filter((key) => !allowed.includes(key));
  if (extras.length) {
    throw new TypeError(label + " contains unsupported fields: " + extras.join(","));
  }
}

function assertOpaqueRef(value, label, prefix) {
  if (typeof value !== "string" || !OPAQUE_REF.test(value) ||
      (prefix && !value.startsWith(prefix + "_"))) {
    throw new TypeError(label + " must be an opaque server-issued reference");
  }
}

function assertCode(value, label) {
  if (typeof value !== "string" || !SAFE_CODE.test(value)) {
    throw new TypeError(label + " must be a normalized code");
  }
}

function assertUtcDate(value, label) {
  if (typeof value !== "string" || !UTC_ISO.test(value) || Number.isNaN(Date.parse(value))) {
    throw new TypeError(label + " must be a UTC ISO timestamp");
  }
  const normalized = new Date(value).toISOString();
  const withoutMilliseconds = normalized.replace(".000Z", "Z");
  if (value !== normalized && value !== withoutMilliseconds) {
    throw new TypeError(label + " must be a canonical UTC ISO timestamp");
  }
}

function assertPolicyVersion(value) {
  if (value !== ACCOUNT_CLOSURE_POLICY_VERSION) {
    throw new TypeError("unknown_account_closure_policy_version");
  }
}

function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (isRecord(value)) {
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + stableJson(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("webcrypto_unavailable");
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

/**
 * Create a minimal closure record.
 *
 * The caller supplies only opaque references and a SHA-256 idempotency-key
 * digest. Raw user IDs, emails, prompts, transcripts and provider credentials
 * are rejected as unsupported fields.
 */
export function createClosureRecord(input) {
  assertRecord(input, "closure request");
  assertOnlyKeys(input, [
    "closureId",
    "subjectRef",
    "idempotencyKeyHash",
    "policyVersion",
    "requestedAt",
  ], "closure request");

  assertOpaqueRef(input.closureId, "closureId", "clo");
  assertOpaqueRef(input.subjectRef, "subjectRef", "sub");
  if (typeof input.idempotencyKeyHash !== "string" || !SHA256.test(input.idempotencyKeyHash)) {
    throw new TypeError("idempotencyKeyHash must be a SHA-256 hex digest");
  }
  assertPolicyVersion(input.policyVersion);
  assertUtcDate(input.requestedAt, "requestedAt");

  return Object.freeze({
    closureId: input.closureId,
    subjectRef: input.subjectRef,
    idempotencyKeyHash: input.idempotencyKeyHash,
    policyVersion: input.policyVersion,
    requestedAt: input.requestedAt,
    state: "requested",
    version: 1,
    lastEventId: null,
    lastUpdatedAt: input.requestedAt,
    resumeState: null,
    blockerCode: null,
  });
}

/**
 * Calculate one append-only state transition.
 *
 * A blocked request can resume only to the exact phase it was blocked from,
 * and only with a separate resolution reference. The append-only event/version
 * still advances. A future database adapter must persist the returned record
 * and event atomically using the compareAndSet metadata.
 */
export function transitionClosure(record, command) {
  assertRecord(record, "closure record");
  assertRecord(command, "closure transition");
  assertOnlyKeys(record, [
    "closureId", "subjectRef", "idempotencyKeyHash", "policyVersion",
    "requestedAt", "state", "version", "lastEventId", "lastUpdatedAt",
    "resumeState", "blockerCode",
  ], "closure record");
  assertOnlyKeys(command, [
    "eventId", "expectedVersion", "toState", "actorRef", "evidenceRef",
    "occurredAt", "blockerCode", "resolutionRef", "reasonCode",
    "receiptRef", "completionGate",
  ], "closure transition");

  assertOpaqueRef(record.closureId, "closureId", "clo");
  assertOpaqueRef(record.subjectRef, "subjectRef", "sub");
  assertPolicyVersion(record.policyVersion);
  assertUtcDate(record.lastUpdatedAt, "lastUpdatedAt");
  assertUtcDate(command.occurredAt, "occurredAt");
  assertOpaqueRef(command.eventId, "eventId", "evt");
  assertOpaqueRef(command.actorRef, "actorRef", "actor");
  assertOpaqueRef(command.evidenceRef, "evidenceRef", "evd");
  if (command.blockerCode !== undefined) assertCode(command.blockerCode, "blockerCode");
  if (command.reasonCode !== undefined) assertCode(command.reasonCode, "reasonCode");
  if (command.resolutionRef !== undefined) assertOpaqueRef(command.resolutionRef, "resolutionRef", "evd");
  if (command.receiptRef !== undefined) assertOpaqueRef(command.receiptRef, "receiptRef", "rcpt");

  if (!ACCOUNT_CLOSURE_STATES.includes(record.state) ||
      !ACCOUNT_CLOSURE_STATES.includes(command.toState)) {
    throw new TypeError("unknown_account_closure_state");
  }
  if (!Number.isInteger(record.version) || record.version < 1 ||
      !Number.isInteger(command.expectedVersion) || command.expectedVersion < 1) {
    throw new TypeError("invalid_closure_version");
  }

  // Replaying the last persisted event is an idempotent no-op.
  if (record.lastEventId === command.eventId) {
    return Object.freeze({
      ok: true,
      duplicate: true,
      record,
      event: null,
      compareAndSet: null,
    });
  }

  if (command.expectedVersion !== record.version) {
    throw new Error("closure_version_conflict");
  }
  if (record.state === "closed_with_receipt" ||
      record.state === "failed" ||
      record.state === "cancelled") {
    throw new Error("closure_state_is_terminal");
  }

  let resumeState = null;
  let blockerCode = null;

  if (command.toState === "blocked") {
    if (!PHASE_ORDER.includes(record.state)) {
      throw new Error("only_active_closure_phases_can_be_blocked");
    }
    assertCode(command.blockerCode, "blockerCode");
    resumeState = record.state;
    blockerCode = command.blockerCode;
  } else if (record.state === "blocked") {
    if (command.toState === "failed" || command.toState === "cancelled") {
      assertCode(command.reasonCode, "reasonCode");
    } else {
      if (command.toState !== record.resumeState) {
        throw new Error("blocked_closure_can_only_resume_its_saved_phase");
      }
      assertOpaqueRef(command.resolutionRef, "resolutionRef", "evd");
    }
  } else if (command.toState === "failed" || command.toState === "cancelled") {
    assertCode(command.reasonCode, "reasonCode");
  } else {
    const expectedNext = NEXT_PHASE[record.state];
    if (command.toState !== expectedNext) {
      throw new Error("non_monotonic_or_skipped_closure_transition");
    }
  }

  if (command.toState === "closed_with_receipt") {
    assertOpaqueRef(command.receiptRef, "receiptRef", "rcpt");
    assertRecord(command.completionGate, "completionGate");
    if (command.completionGate.canClose !== true ||
        !["completed", "completed_with_retention"].includes(command.completionGate.overallStatus)) {
      throw new Error("closure_completion_gate_not_satisfied");
    }
    if (command.completionGate.overallStatus === "completed_with_retention" &&
        command.completionGate.allDataErasedClaimAllowed !== false) {
      throw new Error("retained_data_cannot_be_reported_as_fully_erased");
    }
    if (command.completionGate.overallStatus === "completed" &&
        command.completionGate.allDataErasedClaimAllowed !== true) {
      throw new Error("full_completion_requires_all_erasure_evidence");
    }
  }

  const nextVersion = record.version + 1;
  const nextRecord = Object.freeze({
    ...record,
    state: command.toState,
    version: nextVersion,
    lastEventId: command.eventId,
    lastUpdatedAt: command.occurredAt,
    resumeState,
    blockerCode,
  });

  const event = Object.freeze({
    eventId: command.eventId,
    closureId: record.closureId,
    sequence: nextVersion,
    fromState: record.state,
    toState: command.toState,
    actorRef: command.actorRef,
    evidenceRef: command.evidenceRef,
    occurredAt: command.occurredAt,
    ...(blockerCode ? { blockerCode } : {}),
    ...(command.resolutionRef ? { resolutionRef: command.resolutionRef } : {}),
    ...(command.reasonCode ? { reasonCode: command.reasonCode } : {}),
    ...(command.receiptRef ? { receiptRef: command.receiptRef } : {}),
    ...(command.completionGate ? {
      completionStatus: command.completionGate.overallStatus,
      allDataErasedClaimAllowed: command.completionGate.allDataErasedClaimAllowed === true,
    } : {}),
  });

  return Object.freeze({
    ok: true,
    duplicate: false,
    record: nextRecord,
    event,
    compareAndSet: Object.freeze({
      closureId: record.closureId,
      expectedVersion: record.version,
      uniqueEventId: command.eventId,
    }),
  });
}

/**
 * Evaluate every required data category and the cross-system proof gates.
 * This function does not issue a receipt or perform any deletion.
 */
export function evaluateClosureReceipt(input) {
  assertRecord(input, "receipt evaluation");
  assertOnlyKeys(input, [
    "requiredCategoryKeys", "dispositions", "assurance", "approvedRetentionBasisCodes",
  ], "receipt evaluation");

  const required = input.requiredCategoryKeys;
  const dispositions = input.dispositions;
  if (!Array.isArray(required) || required.length === 0 ||
      required.some((key) => typeof key !== "string" || !SAFE_CODE.test(key)) ||
      new Set(required).size !== required.length) {
    throw new TypeError("requiredCategoryKeys must be a non-empty unique list of policy keys");
  }
  if (!Array.isArray(dispositions)) throw new TypeError("dispositions must be an array");
  const approvedRetentionBasisCodes = input.approvedRetentionBasisCodes;
  if (!Array.isArray(approvedRetentionBasisCodes) ||
      approvedRetentionBasisCodes.some((code) => typeof code !== "string" || !SAFE_CODE.test(code)) ||
      new Set(approvedRetentionBasisCodes).size !== approvedRetentionBasisCodes.length) {
    throw new TypeError("approvedRetentionBasisCodes must be an explicit unique policy-code list");
  }
  const approvedRetentionBases = new Set(approvedRetentionBasisCodes);

  const map = new Map();
  for (const disposition of dispositions) {
    assertRecord(disposition, "category disposition");
    assertOnlyKeys(disposition, [
      "categoryKey", "status", "evidenceRef", "retentionUntil", "retentionBasisCode",
    ], "category disposition");
    assertCode(disposition.categoryKey, "categoryKey");
    if (!ACCOUNT_CLOSURE_CATEGORY_STATES.includes(disposition.status)) {
      throw new TypeError("unknown_receipt_category_state");
    }
    if (disposition.evidenceRef !== undefined && disposition.evidenceRef !== null) {
      assertOpaqueRef(disposition.evidenceRef, "evidenceRef", "evd");
    }
    if (disposition.retentionUntil !== undefined && disposition.retentionUntil !== null) {
      assertUtcDate(disposition.retentionUntil, "retentionUntil");
    }
    if (disposition.retentionBasisCode !== undefined && disposition.retentionBasisCode !== null) {
      assertCode(disposition.retentionBasisCode, "retentionBasisCode");
    }
    if (map.has(disposition.categoryKey)) {
      throw new Error("duplicate_category_disposition");
    }

    if (["completed", "not_applicable"].includes(disposition.status)) {
      assertOpaqueRef(disposition.evidenceRef, "evidenceRef", "evd");
    }
    if (disposition.status === "retained") {
      assertOpaqueRef(disposition.evidenceRef, "evidenceRef", "evd");
      assertCode(disposition.retentionBasisCode, "retentionBasisCode");
      if (!approvedRetentionBases.has(disposition.retentionBasisCode)) {
        throw new Error("unapproved_retention_basis_code");
      }
      assertUtcDate(disposition.retentionUntil, "retentionUntil");
    }
    map.set(disposition.categoryKey, Object.freeze({ ...disposition }));
  }

  const unknown = [...map.keys()].filter((key) => !required.includes(key));
  if (unknown.length) throw new Error("unexpected_category_disposition:" + unknown.join(","));

  const missing = required.filter((key) => !map.has(key));
  const ordered = required.map((key) => map.get(key) ?? Object.freeze({
    categoryKey: key,
    status: "pending",
    evidenceRef: null,
  }));

  const statuses = ordered.map((item) => item.status);
  const hasFailed = statuses.includes("failed");
  const hasPending = missing.length > 0 || statuses.includes("pending") || statuses.includes("unverified");
  const hasRetained = statuses.includes("retained");

  const assurance = isRecord(input.assurance) ? input.assurance : {};
  const assuranceVerified = ASSURANCE_KEYS.every((key) =>
    isRecord(assurance[key]) &&
    assurance[key].verified === true &&
    typeof assurance[key].evidenceRef === "string" &&
    OPAQUE_REF.test(assurance[key].evidenceRef) &&
    assurance[key].evidenceRef.startsWith("evd_")
  );

  let overallStatus = "completed";
  if (hasFailed) overallStatus = "failed";
  else if (hasPending || !assuranceVerified) overallStatus = "pending";
  else if (hasRetained) overallStatus = "completed_with_retention";

  const canClose = overallStatus === "completed" ||
    overallStatus === "completed_with_retention";
  const allDataErasedClaimAllowed = overallStatus === "completed" &&
    assuranceVerified &&
    ordered.every((item) => ["completed", "not_applicable"].includes(item.status));

  return Object.freeze({
    overallStatus,
    canClose,
    canIssueScopedReceipt: true,
    allDataErasedClaimAllowed,
    missingCategoryKeys: Object.freeze(missing),
    retainedCategoryCount: statuses.filter((status) => status === "retained").length,
    unresolvedCategoryCount: statuses.filter((status) =>
      ["pending", "unverified", "failed"].includes(status)
    ).length + missing.length,
    assuranceVerified,
    categories: Object.freeze(ordered),
  });
}

/**
 * Calculate independent tombstone retention from a complete backup inventory.
 * Unknown backup expiry fails closed. The owner-approved safety buffer is
 * fixed at 30 days; callers cannot silently shorten it.
 */
export function calculateTombstoneRetention(input) {
  assertRecord(input, "backup inventory");
  assertOnlyKeys(input, [
    "inventoryComplete", "inventoryEvidenceRef", "asOf", "preClosureBackups",
    "bufferDays", "noPreClosureBackupsAttested",
  ], "backup inventory");

  assertUtcDate(input.asOf, "asOf");
  if (input.bufferDays !== 30) throw new Error("approved_tombstone_buffer_is_30_days");
  if (input.inventoryComplete !== true) {
    return Object.freeze({ verified: false, retentionUntil: null, reasonCode: "backup_inventory_incomplete" });
  }
  assertOpaqueRef(input.inventoryEvidenceRef, "inventoryEvidenceRef", "evd");
  if (!Array.isArray(input.preClosureBackups)) {
    throw new TypeError("preClosureBackups must be an array");
  }

  let latestExpiry = Date.parse(input.asOf);
  const backupRefs = [];

  if (input.preClosureBackups.length === 0 && input.noPreClosureBackupsAttested !== true) {
    return Object.freeze({ verified: false, retentionUntil: null, reasonCode: "empty_backup_inventory_not_attested" });
  }
  if (input.preClosureBackups.length > 0 && input.noPreClosureBackupsAttested === true) {
    throw new Error("backup_inventory_attestation_conflicts_with_snapshot_list");
  }

  for (const backup of input.preClosureBackups) {
    assertRecord(backup, "backup snapshot");
    assertOnlyKeys(backup, ["snapshotRef", "expiresAt", "expiryVerified"], "backup snapshot");
    assertOpaqueRef(backup.snapshotRef, "snapshotRef", "snap");
    if (backup.expiryVerified !== true || typeof backup.expiresAt !== "string") {
      return Object.freeze({ verified: false, retentionUntil: null, reasonCode: "backup_expiry_unverified" });
    }
    assertUtcDate(backup.expiresAt, "backup expiresAt");
    latestExpiry = Math.max(latestExpiry, Date.parse(backup.expiresAt));
    backupRefs.push(backup.snapshotRef);
  }

  const retentionUntil = new Date(latestExpiry + 30 * 24 * 60 * 60 * 1000).toISOString();
  return Object.freeze({
    verified: true,
    retentionUntil,
    bufferDays: 30,
    inventoryEvidenceRef: input.inventoryEvidenceRef,
    backupSnapshotRefs: Object.freeze(backupRefs),
  });
}

/**
 * Build the privacy-minimized sidecar envelope. The caller must write this to
 * an independent encrypted append-only store and verify its checksum. This
 * module deliberately does not select or provision a storage provider.
 */
export async function createTombstoneEnvelope(input) {
  assertRecord(input, "tombstone envelope input");
  assertOnlyKeys(input, [
    "tombstoneId", "closureId", "subjectRef", "closureEpoch", "policyVersion",
    "createdAt", "retention", "categoryDispositionDigest",
  ], "tombstone envelope input");
  assertOpaqueRef(input.tombstoneId, "tombstoneId", "tmb");
  assertOpaqueRef(input.closureId, "closureId", "clo");
  assertOpaqueRef(input.subjectRef, "subjectRef", "sub");
  assertPolicyVersion(input.policyVersion);
  assertUtcDate(input.createdAt, "createdAt");
  if (!Number.isSafeInteger(input.closureEpoch) || input.closureEpoch < 1) {
    throw new TypeError("closureEpoch must be a positive safe integer");
  }
  if (typeof input.categoryDispositionDigest !== "string" ||
      !SHA256.test(input.categoryDispositionDigest)) {
    throw new TypeError("categoryDispositionDigest must be a SHA-256 hex digest");
  }
  assertRecord(input.retention, "retention calculation");
  if (input.retention.verified !== true || input.retention.bufferDays !== 30 ||
      typeof input.retention.retentionUntil !== "string") {
    throw new Error("independent_tombstone_retention_not_verified");
  }
  assertUtcDate(input.retention.retentionUntil, "retentionUntil");
  if (Date.parse(input.retention.retentionUntil) <= Date.parse(input.createdAt)) {
    throw new Error("tombstone_retention_must_extend_beyond_creation");
  }
  assertOpaqueRef(input.retention.inventoryEvidenceRef, "inventoryEvidenceRef", "evd");
  if (!Array.isArray(input.retention.backupSnapshotRefs)) {
    throw new TypeError("backupSnapshotRefs must be an array");
  }
  for (const ref of input.retention.backupSnapshotRefs) {
    assertOpaqueRef(ref, "backupSnapshotRef", "snap");
  }

  const payload = Object.freeze({
    schemaVersion: 1,
    tombstoneId: input.tombstoneId,
    closureId: input.closureId,
    subjectRef: input.subjectRef,
    closureEpoch: input.closureEpoch,
    policyVersion: input.policyVersion,
    createdAt: input.createdAt,
    retentionUntil: input.retention.retentionUntil,
    backupInventoryEvidenceRef: input.retention.inventoryEvidenceRef,
    backupSnapshotRefs: Object.freeze([...input.retention.backupSnapshotRefs]),
    categoryDispositionDigest: input.categoryDispositionDigest,
  });
  const integritySha256 = await sha256Hex(stableJson(payload));
  return Object.freeze({ ...payload, integritySha256 });
}

export async function verifyTombstoneEnvelope(envelope) {
  try {
    assertRecord(envelope, "tombstone envelope");
    assertOnlyKeys(envelope, [
      "schemaVersion", "tombstoneId", "closureId", "subjectRef", "closureEpoch",
      "policyVersion", "createdAt", "retentionUntil", "backupInventoryEvidenceRef",
      "backupSnapshotRefs", "categoryDispositionDigest", "integritySha256",
    ], "tombstone envelope");
    if (envelope.schemaVersion !== 1) return false;
    assertOpaqueRef(envelope.tombstoneId, "tombstoneId", "tmb");
    assertOpaqueRef(envelope.closureId, "closureId", "clo");
    assertOpaqueRef(envelope.subjectRef, "subjectRef", "sub");
    assertPolicyVersion(envelope.policyVersion);
    assertUtcDate(envelope.createdAt, "createdAt");
    assertUtcDate(envelope.retentionUntil, "retentionUntil");
    assertOpaqueRef(envelope.backupInventoryEvidenceRef, "backupInventoryEvidenceRef", "evd");
    if (!Array.isArray(envelope.backupSnapshotRefs)) return false;
    for (const ref of envelope.backupSnapshotRefs) assertOpaqueRef(ref, "backupSnapshotRef", "snap");
    if (!Number.isSafeInteger(envelope.closureEpoch) || envelope.closureEpoch < 1 ||
        typeof envelope.categoryDispositionDigest !== "string" ||
        !SHA256.test(envelope.categoryDispositionDigest) ||
        typeof envelope.integritySha256 !== "string" ||
        !SHA256.test(envelope.integritySha256) ||
        Date.parse(envelope.retentionUntil) <= Date.parse(envelope.createdAt)) {
      return false;
    }
    const { integritySha256, ...payload } = envelope;
    return (await sha256Hex(stableJson(payload))) === integritySha256;
  } catch {
    return false;
  }
}

/**
 * Create an outbox record without payload copies, secrets, provider URLs, or
 * personal identifiers. PayloadRef points to a separate minimized record.
 */
export function createClosureOutboxTask(input) {
  assertRecord(input, "outbox task input");
  assertOnlyKeys(input, [
    "outboxId", "closureId", "subjectRef", "categoryKey", "destination",
    "idempotencyKeyHash", "payloadRef", "createdAt", "maxAttempts",
  ], "outbox task input");
  assertOpaqueRef(input.outboxId, "outboxId", "out");
  assertOpaqueRef(input.closureId, "closureId", "clo");
  assertOpaqueRef(input.subjectRef, "subjectRef", "sub");
  assertOpaqueRef(input.payloadRef, "payloadRef", "evd");
  assertCode(input.categoryKey, "categoryKey");
  if (!OUTBOX_DESTINATIONS.has(input.destination)) {
    throw new TypeError("unsupported_outbox_destination");
  }
  if (typeof input.idempotencyKeyHash !== "string" || !SHA256.test(input.idempotencyKeyHash)) {
    throw new TypeError("idempotencyKeyHash must be a SHA-256 hex digest");
  }
  assertUtcDate(input.createdAt, "createdAt");
  if (!Number.isInteger(input.maxAttempts) || input.maxAttempts < 1 || input.maxAttempts > 20) {
    throw new TypeError("maxAttempts must be from 1 to 20");
  }

  return Object.freeze({
    outboxId: input.outboxId,
    closureId: input.closureId,
    subjectRef: input.subjectRef,
    categoryKey: input.categoryKey,
    destination: input.destination,
    idempotencyKeyHash: input.idempotencyKeyHash,
    payloadRef: input.payloadRef,
    createdAt: input.createdAt,
    availableAt: input.createdAt,
    maxAttempts: input.maxAttempts,
    attempts: 0,
    state: "pending",
    version: 1,
    leaseOwner: null,
    leaseUntil: null,
    lastErrorCode: null,
  });
}

/**
 * Calculate an outbox lease claim. The caller must persist it with a single
 * conditional UPDATE using expectedVersion; this pure helper cannot provide
 * cross-worker atomicity by itself.
 */
function assertOutboxTaskRecord(task) {
  assertRecord(task, "outbox task");
  assertOnlyKeys(task, [
    "outboxId", "closureId", "subjectRef", "categoryKey", "destination",
    "idempotencyKeyHash", "payloadRef", "createdAt", "availableAt",
    "maxAttempts", "attempts", "state", "version", "leaseOwner",
    "leaseUntil", "lastErrorCode",
  ], "outbox task");
  assertOpaqueRef(task.outboxId, "outboxId", "out");
  assertOpaqueRef(task.closureId, "closureId", "clo");
  assertOpaqueRef(task.subjectRef, "subjectRef", "sub");
  assertOpaqueRef(task.payloadRef, "payloadRef", "evd");
  assertCode(task.categoryKey, "categoryKey");
  if (!OUTBOX_DESTINATIONS.has(task.destination)) throw new TypeError("unsupported_outbox_destination");
  if (typeof task.idempotencyKeyHash !== "string" || !SHA256.test(task.idempotencyKeyHash)) {
    throw new TypeError("invalid_outbox_idempotency_hash");
  }
  assertUtcDate(task.createdAt, "createdAt");
  assertUtcDate(task.availableAt, "availableAt");
  if (!Number.isInteger(task.maxAttempts) || task.maxAttempts < 1 || task.maxAttempts > 20 ||
      !Number.isInteger(task.attempts) || task.attempts < 0 || task.attempts > task.maxAttempts ||
      !Number.isInteger(task.version) || task.version < 1) {
    throw new TypeError("invalid_outbox_counters");
  }
  if (!["pending", "processing", "retryable_failure", "processed", "failed"].includes(task.state)) {
    throw new TypeError("invalid_outbox_task_state");
  }
  if (task.lastErrorCode !== null) assertCode(task.lastErrorCode, "lastErrorCode");
  if (task.state === "processing") {
    assertOpaqueRef(task.leaseOwner, "leaseOwner", "worker");
    assertUtcDate(task.leaseUntil, "leaseUntil");
  } else if (task.leaseOwner !== null || task.leaseUntil !== null) {
    throw new TypeError("non_processing_outbox_task_cannot_have_a_lease");
  }
}

export function claimClosureOutboxTask(task, input) {
  assertOutboxTaskRecord(task);
  assertRecord(input, "outbox claim");
  assertOnlyKeys(input, ["workerRef", "expectedVersion", "now", "leaseMilliseconds"], "outbox claim");
  assertOpaqueRef(input.workerRef, "workerRef", "worker");
  assertUtcDate(input.now, "now");
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 ||
      input.expectedVersion !== task.version) {
    throw new Error("outbox_version_conflict");
  }
  if (!Number.isInteger(input.leaseMilliseconds) ||
      input.leaseMilliseconds < 1000 || input.leaseMilliseconds > 15 * 60 * 1000) {
    throw new TypeError("leaseMilliseconds must be between 1 second and 15 minutes");
  }

  if (task.state === "processed" || task.state === "failed") {
    return Object.freeze({ claimed: false, reason: "terminal", task });
  }
  if (task.state === "processing" && task.leaseUntil &&
      Date.parse(task.leaseUntil) > Date.parse(input.now)) {
    return Object.freeze({ claimed: false, reason: "lease_active", task });
  }
  if (!["pending", "retryable_failure", "processing"].includes(task.state)) {
    throw new Error("invalid_outbox_task_state");
  }
  if (task.attempts >= task.maxAttempts) {
    return Object.freeze({ claimed: false, reason: "attempts_exhausted", task });
  }
  if (task.availableAt && Date.parse(task.availableAt) > Date.parse(input.now)) {
    return Object.freeze({ claimed: false, reason: "not_due", task });
  }

  const nextTask = Object.freeze({
    ...task,
    state: "processing",
    attempts: task.attempts + 1,
    version: task.version + 1,
    leaseOwner: input.workerRef,
    leaseUntil: new Date(Date.parse(input.now) + input.leaseMilliseconds).toISOString(),
    lastErrorCode: null,
  });

  return Object.freeze({
    claimed: true,
    task: nextTask,
    compareAndSet: Object.freeze({
      outboxId: task.outboxId,
      expectedVersion: task.version,
      expectedState: task.state,
    }),
  });
}

/**
 * Calculate an outbox settlement. A worker may settle only its current,
 * unexpired lease. Error messages and arbitrary provider responses are never
 * accepted; only normalized error codes are recorded.
 */
export function settleClosureOutboxTask(task, input) {
  assertOutboxTaskRecord(task);
  assertRecord(input, "outbox settlement");
  assertOnlyKeys(input, [
    "workerRef", "expectedVersion", "now", "outcome", "nextAttemptAt", "errorCode",
  ], "outbox settlement");
  assertOpaqueRef(input.workerRef, "workerRef", "worker");
  assertUtcDate(input.now, "now");

  if (input.expectedVersion !== task.version) throw new Error("outbox_version_conflict");
  if (task.state !== "processing" || task.leaseOwner !== input.workerRef ||
      !task.leaseUntil || Date.parse(task.leaseUntil) <= Date.parse(input.now)) {
    throw new Error("outbox_lease_not_owned_or_expired");
  }

  let state;
  let availableAt = task.availableAt;
  let lastErrorCode = null;
  if (input.outcome === "processed") {
    state = "processed";
  } else if (input.outcome === "retryable_failure") {
    assertCode(input.errorCode, "errorCode");
    if (task.attempts >= task.maxAttempts) {
      state = "failed";
      lastErrorCode = input.errorCode;
    } else {
      state = "retryable_failure";
      assertUtcDate(input.nextAttemptAt, "nextAttemptAt");
      if (Date.parse(input.nextAttemptAt) <= Date.parse(input.now)) {
        throw new Error("retry_time_must_be_in_the_future");
      }
      availableAt = input.nextAttemptAt;
      lastErrorCode = input.errorCode;
    }
  } else if (input.outcome === "failed") {
    assertCode(input.errorCode, "errorCode");
    state = "failed";
    lastErrorCode = input.errorCode;
  } else {
    throw new TypeError("unknown_outbox_outcome");
  }

  const nextTask = Object.freeze({
    ...task,
    state,
    version: task.version + 1,
    availableAt,
    leaseOwner: null,
    leaseUntil: null,
    lastErrorCode,
  });
  return Object.freeze({
    task: nextTask,
    compareAndSet: Object.freeze({
      outboxId: task.outboxId,
      expectedVersion: task.version,
      expectedLeaseOwner: input.workerRef,
      expectedLeaseUntil: task.leaseUntil,
    }),
  });
}
