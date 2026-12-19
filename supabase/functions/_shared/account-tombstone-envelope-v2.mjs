/**
 * Version 2 tombstone sidecar envelope.
 *
 * This privacy-minimized module holds only opaque references, the full 22
 * category disposition manifest, approved retention metadata and digests.
 * Encryption and external storage are separate trusted adapters.
 */

export const ACCOUNT_CLOSURE_CATEGORY_KEYS_V2 = Object.freeze([
  "age_assurance_records",
  "ask_usage",
  "auth_identity",
  "cloud_workspace",
  "device_unscoped_resource_state",
  "external_ai_processors",
  "institutional_access_request",
  "learning_evidence_and_consent",
  "managed_auth_security_artifacts",
  "ordinary_device_preferences",
  "outbound_events",
  "parent_managed_device_state",
  "paypal_subscription_metadata",
  "paypal_webhook_ledger",
  "profile",
  "provider_directory_submission",
  "resource_contribution_submission",
  "runtime_logs",
  "shared_catalogue",
  "storage_and_backups",
  "tenant_relationships",
  "user_entitlements",
]);

const CATEGORY_SET = new Set(ACCOUNT_CLOSURE_CATEGORY_KEYS_V2);
const TERMINAL_STATES = new Set(["completed", "retained", "not_applicable"]);
const RETENTION_BASIS_CODES = new Set([
  "legal_requirement",
  "provider_backup_expiry",
  "owner_approved_policy",
]);
const SHA256 = /^[a-f0-9]{64}$/;
const REF_PATTERNS = Object.freeze({
  tmb: /^tmb_[A-Za-z0-9_-]{12,96}$/,
  clo: /^clo_[A-Za-z0-9_-]{12,96}$/,
  sub: /^sub_[A-Za-z0-9_-]{12,96}$/,
  evd: /^evd_[A-Za-z0-9_-]{12,96}$/,
  snap: /^snap_[A-Za-z0-9_-]{12,96}$/,
});
const ENVELOPE_KEYS = Object.freeze([
  "schemaVersion",
  "tombstoneRef",
  "closureRef",
  "subjectRef",
  "closureEpoch",
  "policyVersion",
  "createdAt",
  "retentionUntil",
  "backupInventoryEvidenceRef",
  "backupSnapshotRefs",
  "overallStatus",
  "allDataErasedClaimAllowed",
  "categoryDispositions",
  "categoryDispositionDigest",
  "integritySha256",
]);

function assertRecord(value, name) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(name + "_must_be_an_object");
  }
}

function assertOnlyKeys(value, allowed, name) {
  assertRecord(value, name);
  const set = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!set.has(key)) throw new TypeError(name + "_contains_unexpected_field:" + key);
  }
}

function assertOpaqueRef(value, prefix, name) {
  if (typeof value !== "string" || !REF_PATTERNS[prefix]?.test(value)) {
    throw new TypeError(name + "_must_be_an_opaque_" + prefix + "_reference");
  }
}

function assertUtcDate(value, name) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new TypeError(name + "_must_be_a_canonical_UTC_timestamp");
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) {
    throw new TypeError(name + "_must_be_a_valid_UTC_timestamp");
  }
  return ms;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const output = {};
    for (const key of Object.keys(value).sort()) output[key] = canonicalize(value[key]);
    return output;
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(typeof value === "string" ? value : canonicalJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeSnapshotRefs(value) {
  if (!Array.isArray(value)) throw new TypeError("backupSnapshotRefs_must_be_an_array");
  const refs = value.map((ref, index) => {
    assertOpaqueRef(ref, "snap", "backupSnapshotRefs[" + index + "]");
    return ref;
  });
  if (new Set(refs).size !== refs.length) throw new Error("duplicate_backup_snapshot_reference");
  return refs.sort();
}

function normalizeCategoryDispositions(value, createdAt) {
  if (!Array.isArray(value) || value.length !== ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.length) {
    throw new TypeError("all_22_category_dispositions_are_required");
  }

  const seen = new Set();
  const normalized = [];

  for (const item of value) {
    assertOnlyKeys(
      item,
      ["category", "status", "evidenceRef", "retentionBasisCode", "retentionUntil"],
      "category_disposition",
    );

    if (typeof item.category !== "string" || !CATEGORY_SET.has(item.category)) {
      throw new TypeError("unknown_tombstone_category");
    }
    if (seen.has(item.category)) throw new Error("duplicate_tombstone_category");
    seen.add(item.category);

    if (!TERMINAL_STATES.has(item.status)) {
      throw new Error("tombstone_category_must_have_a_terminal_disposition:" + item.category);
    }
    assertOpaqueRef(item.evidenceRef, "evd", "category_evidence_ref");

    const retentionBasisCode = item.retentionBasisCode ?? null;
    const retentionUntil = item.retentionUntil ?? null;

    if (item.status === "retained") {
      if (!RETENTION_BASIS_CODES.has(retentionBasisCode)) {
        throw new Error("retained_category_requires_an_approved_retention_basis:" + item.category);
      }
      const expiry = assertUtcDate(retentionUntil, "category_retention_until");
      if (expiry <= createdAt) {
        throw new Error("retained_category_expiry_must_be_after_tombstone_creation:" + item.category);
      }
    } else if (retentionBasisCode !== null || retentionUntil !== null) {
      throw new Error("non_retained_category_cannot_carry_retention_metadata:" + item.category);
    }

    normalized.push(Object.freeze({
      category: item.category,
      status: item.status,
      evidenceRef: item.evidenceRef,
      retentionBasisCode,
      retentionUntil,
    }));
  }

  if (seen.size !== ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.length) {
    throw new Error("tombstone_category_manifest_is_incomplete");
  }
  return normalized.sort((a, b) => a.category < b.category ? -1 : a.category > b.category ? 1 : 0);
}

function validateOverallStatus(overallStatus, allDataErasedClaimAllowed, categories) {
  if (!["completed", "completed_with_retention"].includes(overallStatus)) {
    throw new TypeError("invalid_tombstone_overall_status");
  }
  if (typeof allDataErasedClaimAllowed !== "boolean") {
    throw new TypeError("allDataErasedClaimAllowed_must_be_boolean");
  }

  const hasRetained = categories.some(item => item.status === "retained");
  if (overallStatus === "completed") {
    if (!allDataErasedClaimAllowed || hasRetained) {
      throw new Error("completed_tombstone_requires_all_data_erased_gate_and_no_retained_categories");
    }
  } else if (allDataErasedClaimAllowed) {
    throw new Error("completed_with_retention_cannot_claim_all_data_erased");
  }
}

function normalizeRetention(input, createdAt) {
  assertOnlyKeys(
    input,
    ["verified", "retentionUntil", "bufferDays", "inventoryEvidenceRef", "backupSnapshotRefs"],
    "tombstone_retention",
  );
  if (input.verified !== true || input.bufferDays !== 30) {
    throw new Error("independent_tombstone_retention_not_verified");
  }
  const retentionMs = assertUtcDate(input.retentionUntil, "retentionUntil");
  if (retentionMs <= createdAt) throw new Error("tombstone_retention_must_extend_beyond_creation");
  assertOpaqueRef(input.inventoryEvidenceRef, "evd", "inventoryEvidenceRef");
  return {
    retentionUntil: input.retentionUntil,
    backupInventoryEvidenceRef: input.inventoryEvidenceRef,
    backupSnapshotRefs: normalizeSnapshotRefs(input.backupSnapshotRefs),
  };
}

/**
 * Create a v2 sidecar envelope from the persisted 22-category completion
 * receipt. The category digest covers the full sorted list; the outer
 * integrity digest covers every envelope field except itself.
 */
export async function createTombstoneEnvelopeV2(input) {
  assertOnlyKeys(input, [
    "tombstoneRef",
    "closureRef",
    "subjectRef",
    "closureEpoch",
    "policyVersion",
    "createdAt",
    "retention",
    "overallStatus",
    "allDataErasedClaimAllowed",
    "categoryDispositions",
  ], "tombstone_envelope_v2_input");

  assertOpaqueRef(input.tombstoneRef, "tmb", "tombstoneRef");
  assertOpaqueRef(input.closureRef, "clo", "closureRef");
  assertOpaqueRef(input.subjectRef, "sub", "subjectRef");
  if (!Number.isSafeInteger(input.closureEpoch) || input.closureEpoch < 1) {
    throw new TypeError("closureEpoch_must_be_a_positive_safe_integer");
  }
  if (input.policyVersion !== "1.1.0") throw new Error("unsupported_account_closure_policy_version");

  const createdAtMs = assertUtcDate(input.createdAt, "createdAt");
  const retention = normalizeRetention(input.retention, createdAtMs);
  const categoryDispositions = normalizeCategoryDispositions(input.categoryDispositions, createdAtMs);
  validateOverallStatus(input.overallStatus, input.allDataErasedClaimAllowed, categoryDispositions);

  const categoryDispositionDigest = await sha256Hex(categoryDispositions);
  const payload = Object.freeze({
    schemaVersion: 2,
    tombstoneRef: input.tombstoneRef,
    closureRef: input.closureRef,
    subjectRef: input.subjectRef,
    closureEpoch: input.closureEpoch,
    policyVersion: input.policyVersion,
    createdAt: input.createdAt,
    retentionUntil: retention.retentionUntil,
    backupInventoryEvidenceRef: retention.backupInventoryEvidenceRef,
    backupSnapshotRefs: Object.freeze([...retention.backupSnapshotRefs]),
    overallStatus: input.overallStatus,
    allDataErasedClaimAllowed: input.allDataErasedClaimAllowed,
    categoryDispositions: Object.freeze(categoryDispositions),
    categoryDispositionDigest,
  });
  const integritySha256 = await sha256Hex(payload);
  return Object.freeze({ ...payload, integritySha256 });
}

/**
 * Verify the complete v2 envelope. Returns false for missing categories,
 * unknown categories, unsupported retention bases, non-terminal dispositions,
 * extra personal-data fields or any digest/integrity mismatch.
 */
export async function verifyTombstoneEnvelopeV2(envelope) {
  try {
    assertOnlyKeys(envelope, ENVELOPE_KEYS, "tombstone_envelope_v2");
    if (envelope.schemaVersion !== 2) return false;
    assertOpaqueRef(envelope.tombstoneRef, "tmb", "tombstoneRef");
    assertOpaqueRef(envelope.closureRef, "clo", "closureRef");
    assertOpaqueRef(envelope.subjectRef, "sub", "subjectRef");
    if (!Number.isSafeInteger(envelope.closureEpoch) || envelope.closureEpoch < 1) return false;
    if (envelope.policyVersion !== "1.1.0") return false;

    const createdAtMs = assertUtcDate(envelope.createdAt, "createdAt");
    const retentionUntilMs = assertUtcDate(envelope.retentionUntil, "retentionUntil");
    if (retentionUntilMs <= createdAtMs) return false;
    assertOpaqueRef(envelope.backupInventoryEvidenceRef, "evd", "backupInventoryEvidenceRef");
    const backupSnapshotRefs = normalizeSnapshotRefs(envelope.backupSnapshotRefs);
    const categoryDispositions = normalizeCategoryDispositions(envelope.categoryDispositions, createdAtMs);
    validateOverallStatus(envelope.overallStatus, envelope.allDataErasedClaimAllowed, categoryDispositions);

    const categoryDispositionDigest = await sha256Hex(categoryDispositions);
    if (envelope.categoryDispositionDigest !== categoryDispositionDigest || !SHA256.test(envelope.integritySha256)) {
      return false;
    }

    const payload = {
      schemaVersion: 2,
      tombstoneRef: envelope.tombstoneRef,
      closureRef: envelope.closureRef,
      subjectRef: envelope.subjectRef,
      closureEpoch: envelope.closureEpoch,
      policyVersion: envelope.policyVersion,
      createdAt: envelope.createdAt,
      retentionUntil: envelope.retentionUntil,
      backupInventoryEvidenceRef: envelope.backupInventoryEvidenceRef,
      backupSnapshotRefs,
      overallStatus: envelope.overallStatus,
      allDataErasedClaimAllowed: envelope.allDataErasedClaimAllowed,
      categoryDispositions,
      categoryDispositionDigest,
    };
    return (await sha256Hex(payload)) === envelope.integritySha256;
  } catch {
    return false;
  }
}
