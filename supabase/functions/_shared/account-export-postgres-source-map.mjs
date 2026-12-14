/**
 * Read-only mapping from the observed production Postgres schema to the
 * normalized records expected by account-export-orchestrator.mjs.
 * This module performs no database or network I/O.
 */
const READ_SPECS = [
  {
    sourceId: "profile", collection: "records", schema: "public", table: "profiles",
    filterMode: "owner_eq", ownerColumn: "id", ownerField: "userId",
    selectColumns: ["id", "display_name", "created_at"], orderBy: ["id"],
    fields: [["userId", "id"], ["displayName", "display_name"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "cloud_workspace", collection: "records", schema: "public", table: "user_workspaces",
    filterMode: "owner_eq", ownerColumn: "user_id", ownerField: "userId",
    selectColumns: ["user_id", "state", "created_at", "updated_at"], orderBy: ["user_id"],
    fields: [["userId", "user_id"], ["state", "state"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "ask_usage", collection: "records", schema: "private", table: "ask_usage_daily",
    filterMode: "owner_eq", ownerColumn: "user_id", ownerField: "userId",
    // Read through the same service-only STABLE snapshot RPC as every server source.
    // The preview adapter pages this already-captured result in memory.
    accessMode: "single_snapshot_rpc_service_only",
    rpcName: "account_export_snapshot_v1",
    selectColumns: ["user_id", "usage_date", "prompts_used", "updated_at"], orderBy: ["user_id", "usage_date"],
    identityColumns: ["user_id", "usage_date"], identityField: "id",
    fields: [["userId", "user_id"], ["day", "usage_date"], ["count", "prompts_used"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "entitlements", collection: "records", schema: "public", table: "user_entitlements",
    filterMode: "owner_eq", ownerColumn: "user_id", ownerField: "userId",
    // created_by is an administrator/third-party Auth reference: deliberately not selected.
    selectColumns: ["user_id", "plan_key", "billing_cycle", "status", "starts_at", "expires_at", "source", "updated_at"],
    orderBy: ["user_id"],
    fields: [["userId", "user_id"], ["plan", "plan_key"], ["billingCycle", "billing_cycle"], ["status", "status"], ["startsAt", "starts_at"], ["expiresAt", "expires_at"], ["source", "source"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "paypal_subscription_metadata", collection: "records", schema: "public", table: "paypal_subscriptions",
    filterMode: "owner_eq", ownerColumn: "user_id", ownerField: "userId",
    selectColumns: ["id", "user_id", "paypal_subscription_id", "paypal_plan_id", "plan_key", "status", "payer_email", "next_billing_time", "last_payment_at", "payment_status", "cancel_requested_at", "created_at", "updated_at"],
    orderBy: ["id"],
    fields: [["id", "id"], ["userId", "user_id"], ["paypalSubscriptionId", "paypal_subscription_id"], ["paypalPlanId", "paypal_plan_id"], ["plan", "plan_key"], ["status", "status"], ["payerEmail", "payer_email"], ["nextBillingTime", "next_billing_time"], ["lastPaymentAt", "last_payment_at"], ["paymentStatus", "payment_status"], ["cancelRequestedAt", "cancel_requested_at"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "institutional_access_request", collection: "records", schema: "public", table: "institutional_access_requests",
    filterMode: "owner_eq", ownerColumn: "user_id", ownerField: "userId",
    selectColumns: ["id", "user_id", "organization_name", "contact_email", "contact_role", "estimated_seats", "message", "consent_to_contact", "status", "created_at"],
    orderBy: ["id"],
    fields: [["id", "id"], ["userId", "user_id"], ["organizationName", "organization_name"], ["contactEmail", "contact_email"], ["contactRole", "contact_role"], ["estimatedSeats", "estimated_seats"], ["message", "message"], ["consentToContact", "consent_to_contact"], ["status", "status"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "provider_directory_submission", collection: "records", schema: "public", table: "provider_directory_submissions",
    filterMode: "owner_eq", ownerColumn: "owner_id", ownerField: "ownerId",
    // reviewed_by is a third-party reviewer Auth reference: deliberately not selected.
    selectColumns: ["id", "owner_id", "display_name", "provider_type", "website", "biography", "languages", "subjects", "learning_stages", "status", "note", "reviewed_at", "created_at", "updated_at"],
    orderBy: ["id"],
    fields: [["id", "id"], ["ownerId", "owner_id"], ["displayName", "display_name"], ["providerType", "provider_type"], ["website", "website"], ["biography", "biography"], ["languages", "languages"], ["subjects", "subjects"], ["learningStages", "learning_stages"], ["status", "status"], ["note", "note"], ["reviewedAt", "reviewed_at"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "resource_contribution_submission", collection: "submissions", schema: "public", table: "resource_contribution_submissions",
    filterMode: "owner_eq", ownerColumn: "contributor_id", ownerField: "contributorId",
    // reviewed_by is a third-party reviewer Auth reference: deliberately not selected.
    selectColumns: ["id", "contributor_id", "name", "status", "records", "record_count", "note", "reviewed_at", "created_at", "updated_at"],
    orderBy: ["id"],
    fields: [["id", "id"], ["contributorId", "contributor_id"], ["name", "name"], ["status", "status"], ["records", "records"], ["recordCount", "record_count"], ["note", "note"], ["reviewedAt", "reviewed_at"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "resource_contribution_submission", collection: "items", schema: "public", table: "resource_contribution_items",
    filterMode: "submission_id_in", ownerColumn: null, ownerField: null,
    parentSourceId: "resource_contribution_submission", relatedSubmissionColumn: "submission_id",
    selectColumns: ["submission_id", "resource_id", "category_id", "created_resource", "created_category_link", "created_at"],
    orderBy: ["submission_id", "resource_id", "category_id"],
    identityColumns: ["submission_id", "resource_id", "category_id"], identityField: "itemId",
    fields: [["submissionId", "submission_id"], ["resourceId", "resource_id"], ["categoryId", "category_id"], ["createdResource", "created_resource"], ["createdCategoryLink", "created_category_link"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "resource_contribution_submission", collection: "audit", schema: "public", table: "resource_contribution_audit",
    filterMode: "submission_id_in", ownerColumn: null, ownerField: null,
    parentSourceId: "resource_contribution_submission", relatedSubmissionColumn: "submission_id",
    // actor_id and free-form audit note are deliberately excluded.
    selectColumns: ["id", "submission_id", "action", "affected_count", "created_at"], orderBy: ["id"],
    fields: [["id", "id"], ["submissionId", "submission_id"], ["action", "action"], ["affectedCount", "affected_count"], ["createdAt", "created_at"]],
  },
];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export const ACCOUNT_EXPORT_POSTGRES_SOURCE_MAP_VERSION = "1.0.0";

export const ACCOUNT_EXPORT_POSTGRES_READ_SPECS = Object.freeze(
  READ_SPECS.map(spec => Object.freeze({
    ...spec,
    selectColumns: Object.freeze([...spec.selectColumns]),
    orderBy: Object.freeze([...spec.orderBy]),
    fields: Object.freeze(spec.fields.map(pair => Object.freeze([...pair]))),
    ...(spec.identityColumns ? { identityColumns: Object.freeze([...spec.identityColumns]) } : {}),
  }))
);

export function getPostgresAccountExportReadSpec(sourceId, collection = "records") {
  const spec = READ_SPECS.find(item => item.sourceId === sourceId && item.collection === collection);
  if (!spec) throw new Error("unsupported_source_collection");
  return {
    ...spec,
    selectColumns: [...spec.selectColumns],
    orderBy: [...spec.orderBy],
    fields: spec.fields.map(pair => [...pair]),
    ...(spec.identityColumns ? { identityColumns: [...spec.identityColumns] } : {}),
  };
}

/**
 * Verify query results and normalize only explicitly allowlisted columns.
 * Direct-owner tables must match their physical owner column. Contribution
 * child tables must match a previously owner-scoped submission ID.
 */
export function projectPostgresAccountExportRows({
  sourceId,
  collection = "records",
  rows,
  ownerSubject,
  relatedSubmissionIds,
} = {}) {
  const spec = getPostgresAccountExportReadSpec(sourceId, collection);
  if (!Array.isArray(rows)) throw new Error("invalid_rows");
  if (typeof ownerSubject !== "string" || !ownerSubject.trim()) throw new Error("invalid_owner_subject");

  let allowedSubmissionIds = null;
  if (spec.filterMode === "submission_id_in") {
    if (!Array.isArray(relatedSubmissionIds)) throw new Error("submission_scope_required");
    if (new Set(relatedSubmissionIds).size !== relatedSubmissionIds.length
      || relatedSubmissionIds.some(id => typeof id !== "string" || !id.trim())) {
      throw new Error("invalid_submission_scope");
    }
    allowedSubmissionIds = new Set(relatedSubmissionIds);
  }

  const projected = [];
  for (const row of rows) {
    if (!isRecord(row)) throw new Error("invalid_row");
    if (spec.filterMode === "owner_eq" && row[spec.ownerColumn] !== ownerSubject) {
      throw new Error("owner_scope_violation");
    }
    if (spec.filterMode === "submission_id_in"
      && !allowedSubmissionIds.has(row[spec.relatedSubmissionColumn])) {
      throw new Error("submission_scope_violation");
    }

    const output = {};
    for (const [targetField, sourceColumn] of spec.fields) {
      if (Object.prototype.hasOwnProperty.call(row, sourceColumn)) output[targetField] = row[sourceColumn];
    }
    if (spec.identityField) {
      const identityValues = spec.identityColumns.map(column => row[column]);
      if (identityValues.some(value => value === null || value === undefined || String(value) === "")) {
        throw new Error("missing_composite_identity");
      }
      output[spec.identityField] = identityValues.map(String).join(":");
    }
    projected.push(output);
  }
  return projected;
}
