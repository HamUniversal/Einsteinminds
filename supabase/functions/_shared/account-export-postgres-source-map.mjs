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
    sourceId: "saved_resource_metadata", collection: "records", schema: "public", table: "resources",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    accessMode: "single_snapshot_rpc_service_only",
    rpcName: "account_export_snapshot_v2",
    selectColumns: [
      "owner_user_id", "id", "canonical_url", "official_domain", "name", "resource_type",
      "directory_description", "provider_introduction", "intro_status", "intro_source_url",
      "intro_language", "original_language", "supported_languages", "country_or_region",
      "cost_model", "pricing_url", "accessibility_metadata", "licensing_metadata", "privacy_url",
      "evidence_status", "source_status", "editorial_status", "learning_stages",
      "learning_stage_evidence_url", "learning_stage_reviewed_at", "is_published",
      "first_seen_at", "last_checked_at", "last_successful_link_check", "created_at", "updated_at",
    ],
    orderBy: ["id"],
    fields: [
      ["userId", "owner_user_id"], ["id", "id"], ["canonicalUrl", "canonical_url"],
      ["officialDomain", "official_domain"], ["name", "name"], ["resourceType", "resource_type"],
      ["directoryDescription", "directory_description"], ["providerIntroduction", "provider_introduction"],
      ["introStatus", "intro_status"], ["introSourceUrl", "intro_source_url"],
      ["introLanguage", "intro_language"], ["originalLanguage", "original_language"],
      ["supportedLanguages", "supported_languages"], ["countryOrRegion", "country_or_region"],
      ["costModel", "cost_model"], ["pricingUrl", "pricing_url"],
      ["accessibilityMetadata", "accessibility_metadata"], ["licensingMetadata", "licensing_metadata"],
      ["privacyUrl", "privacy_url"], ["evidenceStatus", "evidence_status"],
      ["sourceStatus", "source_status"], ["editorialStatus", "editorial_status"],
      ["learningStages", "learning_stages"], ["learningStageEvidenceUrl", "learning_stage_evidence_url"],
      ["learningStageReviewedAt", "learning_stage_reviewed_at"], ["isPublished", "is_published"],
      ["firstSeenAt", "first_seen_at"], ["lastCheckedAt", "last_checked_at"],
      ["lastSuccessfulLinkCheck", "last_successful_link_check"], ["createdAt", "created_at"],
      ["updatedAt", "updated_at"],
    ],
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
  {
    sourceId: "tenant_relationships", collection: "principals", schema: "private", table: "learning_principal_refs",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "principal_ref", "status", "created_at", "updated_at"], orderBy: ["principal_ref"],
    fields: [["userId", "owner_user_id"], ["principalRef", "principal_ref"], ["status", "status"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "tenant_relationships", collection: "role_grants", schema: "private", table: "tenant_role_grants",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "grant_id", "tenant_ref", "tenant_type", "tenant_display_name", "tenant_jurisdiction", "role_key", "scope_type", "scope_ref_count", "include_descendants", "capabilities", "status", "verification_status", "verification_method", "policy_version", "issued_at", "valid_from", "expires_at", "revoked_at"],
    orderBy: ["issued_at", "grant_id"],
    fields: [["userId", "owner_user_id"], ["grantId", "grant_id"], ["tenantRef", "tenant_ref"], ["tenantType", "tenant_type"], ["tenantDisplayName", "tenant_display_name"], ["tenantJurisdiction", "tenant_jurisdiction"], ["roleKey", "role_key"], ["scopeType", "scope_type"], ["scopeRefCount", "scope_ref_count"], ["includeDescendants", "include_descendants"], ["capabilities", "capabilities"], ["status", "status"], ["verificationStatus", "verification_status"], ["verificationMethod", "verification_method"], ["policyVersion", "policy_version"], ["issuedAt", "issued_at"], ["validFrom", "valid_from"], ["expiresAt", "expires_at"], ["revokedAt", "revoked_at"]],
  },
  {
    sourceId: "tenant_relationships", collection: "learner_relationships", schema: "private", table: "learner_relationships",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "relationship_id", "account_position", "relationship_type", "status", "jurisdiction", "verification_status", "verification_method", "policy_version", "valid_from", "expires_at", "revoked_at", "created_at", "tenant_display_name", "tenant_type"],
    orderBy: ["created_at", "relationship_id"],
    fields: [["userId", "owner_user_id"], ["relationshipId", "relationship_id"], ["accountPosition", "account_position"], ["relationshipType", "relationship_type"], ["status", "status"], ["jurisdiction", "jurisdiction"], ["verificationStatus", "verification_status"], ["verificationMethod", "verification_method"], ["policyVersion", "policy_version"], ["validFrom", "valid_from"], ["expiresAt", "expires_at"], ["revokedAt", "revoked_at"], ["createdAt", "created_at"], ["tenantDisplayName", "tenant_display_name"], ["tenantType", "tenant_type"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "evidence_events", schema: "public", table: "learning_evidence_events",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "id", "consent_event_id", "thread_id", "path_id", "subject_area", "concept_key", "concept", "event_type", "outcome", "independence", "independence_basis", "support_level", "assessment_key", "context_key", "attempt_key", "occurred_at", "source", "schema_version", "evidence_note", "created_at"],
    orderBy: ["occurred_at", "id"],
    fields: [["userId", "owner_user_id"], ["id", "id"], ["consentEventId", "consent_event_id"], ["threadId", "thread_id"], ["pathId", "path_id"], ["subjectArea", "subject_area"], ["conceptKey", "concept_key"], ["concept", "concept"], ["eventType", "event_type"], ["outcome", "outcome"], ["independence", "independence"], ["independenceBasis", "independence_basis"], ["supportLevel", "support_level"], ["assessmentKey", "assessment_key"], ["contextKey", "context_key"], ["attemptKey", "attempt_key"], ["occurredAt", "occurred_at"], ["source", "source"], ["schemaVersion", "schema_version"], ["evidenceNote", "evidence_note"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "consent_events", schema: "public", table: "learning_record_consent_events",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "id", "event_sequence", "decision", "purpose", "consent_policy_version", "notice_sha256", "eligibility_policy_version", "eligibility_reference_id", "schema_version", "created_at"],
    orderBy: ["event_sequence", "id"],
    fields: [["userId", "owner_user_id"], ["id", "id"], ["eventSequence", "event_sequence"], ["decision", "decision"], ["purpose", "purpose"], ["consentPolicyVersion", "consent_policy_version"], ["noticeSha256", "notice_sha256"], ["eligibilityPolicyVersion", "eligibility_policy_version"], ["eligibilityReferenceId", "eligibility_reference_id"], ["schemaVersion", "schema_version"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "assessment_sessions", schema: "public", table: "learning_assessment_sessions",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "id", "thread_id", "assessment_id", "consent_event_id", "subject_area", "concept_key", "concept", "path_id", "support_seen", "status", "issued_at", "updated_at", "answered_at", "tutor_policy_version", "tutor_policy_ref", "tutor_execution_ref"],
    orderBy: ["issued_at", "id"],
    fields: [["userId", "owner_user_id"], ["id", "id"], ["threadId", "thread_id"], ["assessmentId", "assessment_id"], ["consentEventId", "consent_event_id"], ["subjectArea", "subject_area"], ["conceptKey", "concept_key"], ["concept", "concept"], ["pathId", "path_id"], ["supportSeen", "support_seen"], ["status", "status"], ["issuedAt", "issued_at"], ["updatedAt", "updated_at"], ["answeredAt", "answered_at"], ["tutorPolicyVersion", "tutor_policy_version"], ["tutorPolicyRef", "tutor_policy_ref"], ["tutorExecutionRef", "tutor_execution_ref"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "disclosure_events", schema: "private", table: "learning_evidence_disclosure_events",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "event_id", "event_sequence", "tenant_ref", "decision", "purpose_id", "source_policy_ref", "policy_version", "notice_sha256", "created_at"],
    orderBy: ["event_sequence", "event_id"],
    fields: [["userId", "owner_user_id"], ["eventId", "event_id"], ["eventSequence", "event_sequence"], ["tenantRef", "tenant_ref"], ["decision", "decision"], ["purposeId", "purpose_id"], ["sourcePolicyRef", "source_policy_ref"], ["policyVersion", "policy_version"], ["noticeSha256", "notice_sha256"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "identity_refs", schema: "private", table: "learning_evidence_identity_refs",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "tenant_ref", "purpose_id", "learner_ref", "key_version", "status", "created_at", "updated_at"],
    orderBy: ["created_at", "learner_ref"],
    fields: [["userId", "owner_user_id"], ["tenantRef", "tenant_ref"], ["purposeId", "purpose_id"], ["learnerRef", "learner_ref"], ["keyVersion", "key_version"], ["status", "status"], ["createdAt", "created_at"], ["updatedAt", "updated_at"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "tenant_projection_refs", schema: "private", table: "learning_evidence_tenant_event_refs",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "projection_event_id", "tenant_ref", "source_event_id", "created_at"],
    orderBy: ["created_at", "projection_event_id"],
    fields: [["userId", "owner_user_id"], ["projectionEventId", "projection_event_id"], ["tenantRef", "tenant_ref"], ["sourceEventId", "source_event_id"], ["createdAt", "created_at"]],
  },
  {
    sourceId: "learning_evidence_and_consent", collection: "tutor_policy_provenance", schema: "private", table: "learning_evidence_tutor_policy_provenance",
    filterMode: "owner_eq", ownerColumn: "owner_user_id", ownerField: "userId",
    selectColumns: ["owner_user_id", "event_id", "policy_version", "policy_ref", "execution_ref", "captured_at"],
    orderBy: ["captured_at", "event_id"],
    fields: [["userId", "owner_user_id"], ["eventId", "event_id"], ["policyVersion", "policy_version"], ["policyRef", "policy_ref"], ["executionRef", "execution_ref"], ["capturedAt", "captured_at"]],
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
