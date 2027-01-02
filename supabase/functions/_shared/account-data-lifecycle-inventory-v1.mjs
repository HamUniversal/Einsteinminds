/**
 * Canonical GEA account-data lifecycle inventory.
 * Metadata only: never place account records, provider tokens or secret values here.
 * Aligns export sources, deletion dispositions and recovery coverage.
 */
export const ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION = "1.12.0";

const SERVER_SOURCE_ACCEPTANCE_PROOF_IDS = new Set(["auth_identity","profile","saved_resource_metadata","ask_usage","entitlements","paypal_subscription_metadata","institutional_access_request","provider_directory_submission","resource_contribution_submission"]);
const SERVER_SOURCE_ACCEPTANCE_PROOF_SHA256 = Object.freeze({"auth_identity":"fe9a71857bbc93d119a7d50efa62285d7f6fd706d2f1cb3a9d35d3455e2f1c2c","profile":"97faa7609d330f8efb0ed8231e7818afef0150101b43fc17f1a6857c6791ccf3","saved_resource_metadata":"7111b91d2f9ba82ce14c3b55ca2ee65ea8b037cbc9b92f3589542f299dac5943","ask_usage":"c588c2a6ad3d8f0959ac9b1437a8f716a56126d0d35a9c903ecf9f30dc65fcbc","entitlements":"4720d5f4282163c2e56125286a9128a0316431c2f2f50fa38614a0a17f457541","paypal_subscription_metadata":"00e44dcf023007d24c96860b4d5ac6bc4741add6afbe83be3c1df25d9fcd73ec","institutional_access_request":"e4da7651e61712f9d98acdf8a3060fdf37064cf6c3e50e025a3fabca5b6ef9a7","provider_directory_submission":"f442ad34a4f7696b4461bf72a99145aeddd3811196944d34f431c075282e7921","resource_contribution_submission":"6c63abf4aa8a1dfaa8f80578b250ee8c9216c962b09fe71bcd0084f8394414d5"});

const SOURCE_ROWS = [
  ["auth_identity","required_owner_data",true,"complete","auth_identity","delete_auth_identity_after_verified_receipt_and_detachment","supabase_auth_data"],
  ["profile","required_owner_data",true,"complete","profile","delete_owner_profile_row","supabase_database"],
  ["cloud_workspace","required_owner_data",true,"partial_schema","cloud_workspace","delete_owner_workspace_after_export_and_retention_review","supabase_database"],
  ["saved_resource_metadata","required_owner_data",true,"complete","cloud_workspace","remove_owner_saved_id_references_preserve_global_catalogue","supabase_database"],
  ["parent_managed_device_state","conditional_device",true,"unverified_device_provenance","parent_managed_device_state","erase_owner_bound_parent_device_state_or_record_unavailable","client_device_state"],
  ["ordinary_device_preferences","conditional_device",true,"unverified_device_provenance","ordinary_device_preferences","erase_owner_bound_device_preferences_or_record_unavailable","client_device_state"],
  ["device_unscoped_resource_state","disclosed_exclusion",false,"excluded_unattributable_device_cache","device_unscoped_resource_state","do_not_attribute_shared_browser_cache_require_device_clearance","client_device_state"],
  ["classic_local_workspace_state","conditional_device",true,"classic_local_workspace_reconciliation_missing","device_unscoped_resource_state","reconcile_owner_scoped_local_workspace_or_record_unavailable","client_device_state"],
  ["classic_session_chat_history","conditional_device",true,"device_handoff_present_unattested","device_unscoped_resource_state","export_or_clear_owner_bound_session_history","client_device_state"],
  ["classic_legacy_archive","disclosed_exclusion",false,"excluded_unattributable_legacy_archive","device_unscoped_resource_state","resolve_owner_then_export_or_securely_dispose","client_device_state"],
  ["ask_usage","required_owner_data",true,"complete","ask_usage","delete_owner_usage_rows_subject_to_minimal_security_retention","supabase_database"],
  ["entitlements","required_owner_data",true,"complete","entitlements","revoke_entitlements_and_remove_owner_mapping","supabase_database"],
  ["paypal_subscription_metadata","required_owner_data",true,"complete","paypal_subscription_metadata","cancel_provider_subscription_then_minimize_local_metadata","external_processor_state"],
  ["institutional_access_request","required_owner_data",true,"complete","institutional_access_request","delete_owner_request_or_record_approved_retention","supabase_database"],
  ["provider_directory_submission","required_owner_data",true,"complete","provider_directory_submission","delete_or_deidentify_owner_submission_under_directory_policy","supabase_database"],
  ["resource_contribution_submission","required_owner_data",true,"complete","resource_contribution_submission","remove_owner_submission_preserve_approved_shared_catalogue_items","supabase_database"],
  ["tenant_relationships","required_owner_data",true,"complete","tenant_relationships","revoke_owner_grants_without_deleting_tenant_policy","supabase_database"],
  ["learning_evidence_and_consent","required_owner_data",true,"complete","learning_evidence_and_consent","delete_or_retain_evidence_under_consent_and_audit_policy","supabase_database"],
  ["age_assurance_records","staging_only",false,"not_applicable_production_absent","age_assurance_records","request_processor_disposition_minimize_compliance_evidence","external_processor_state"],
  ["shared_catalogue","shared_nonpersonal",false,"excluded_shared_nonpersonal","shared_catalogue","preserve_global_catalogue_remove_only_owner_links","supabase_database"],
  ["outbound_events","shared_nonpersonal",false,"excluded_shared_nonpersonal","outbound_events","cancel_account_bound_pending_events_retain_minimal_delivery_audit","supabase_database"],
  ["paypal_webhook_ledger","shared_nonpersonal",false,"excluded_shared_processor_ledger","paypal_webhook_ledger","retain_minimal_financial_webhook_audit_under_approved_policy","external_processor_state"],
  ["managed_auth_security_artifacts","credential_exclusion",false,"excluded_credentials","managed_auth_security_artifacts","revoke_sessions_tokens_without_exporting_secret_material","supabase_auth_data"],
  ["runtime_logs","disclosed_exclusion",true,"external_log_coverage_unverified","runtime_logs","delete_or_pseudonymize_account_logs_or_record_retention_expiry","platform_runtime_logs"],
  ["external_ai_processors","disclosed_exclusion",true,"processor_data_coverage_unverified","external_ai_processors","request_provider_deletion_and_verify_receipt","external_processor_state"],
  ["storage_and_backups","disclosed_exclusion",true,"backup_inventory_unverified","storage_and_backups","inventory_snapshots_disclose_expiry_publish_verified_tombstone","supabase_storage_object_bytes"]
].map(([sourceId,classification,requiredForExport,exportReadiness,deletionCategory,deletionDisposition,recoveryComponent]) => {
  const proofDescriptor = sourceId === "tenant_relationships"
    ? {
      sourceId,
      runId:52841516597,
      jobId:163576100121,
      runUrl:"https://github.com/HamUniversal/Einsteinminds/actions/runs/52841516597",
      headSha:"d78b37d497dc7ceed43f22f033476de9f58ceb57",
      conclusion:"success",
      checksPassed:121,
      verifiedAt:"2026-12-30T21:18:56Z",
      seedFixtureGitBlobSha:"f3c811642712e488c5694016211c6dc3f3838446",
      integrationTestGitBlobSha:"08e1c3e474e6e1c6eb4764737d44789bc3377139",
      scope:"Two synthetic Auth subjects; principal, role-grant and learner-relationship collections populated; strict owner equality and counterparty identity minimisation verified."
    }
    : sourceId === "learning_evidence_and_consent"
    ? {
      sourceId,
      runId:52841516597,
      jobId:163576100121,
      runUrl:"https://github.com/HamUniversal/Einsteinminds/actions/runs/52841516597",
      headSha:"d78b37d497dc7ceed43f22f033476de9f58ceb57",
      conclusion:"success",
      checksPassed:121,
      verifiedAt:"2026-12-30T21:18:56Z",
      seedFixtureGitBlobSha:"f3c811642712e488c5694016211c6dc3f3838446",
      integrationTestGitBlobSha:"08e1c3e474e6e1c6eb4764737d44789bc3377139",
      scope:"Two synthetic Auth subjects; evidence, consent, assessment, disclosure, identity-reference, tenant-projection-reference and Tutor-provenance collections populated; strict owner equality verified for each collection and cross-account exclusion confirmed."
    }
    : sourceId === "age_assurance_records"
    ? {
      sourceId,
      environment:"production",
      result:"not_applicable",
      reference:"Supabase Production catalog readback (2027-01-02): information_schema.tables and to_regclass checks found no production k-ID/age-assurance source tables.",
      verifiedAt:"2027-01-02",
      scope:"No production kid_age_assurance_sessions, kid_age_assurance_events, kid_age_assurance_revocations, learning_record_eligibility_events or age_assurance_records table exists. Age-assurance records are staging-only and are not current production account data."
    }
    : sourceId === "auth_identity"
    ? {
      sourceId,
      runUrl:"https://github.com/HamUniversal/Einsteinminds/actions/runs/53296410194",
      verifiedAt:"2027-01-02T12:19:28.308Z",
      acceptanceProjectRef:"vtxgzbpywzfsxuqrbcfn",
      integrationTestGitSha:"0f159005a6c2344842cc080aabb23600f73fa50c",
      scope:"Hosted Acceptance smoke created one disposable synthetic Auth identity, verified the owner-bound account_export_snapshot_v2 subject and stable statement metadata with all ten GEA source arrays, then deleted the synthetic Auth identity and independently verified its absence; no tenant, operator, learner, consent, evidence or closure rows were written."
    }
    : SERVER_SOURCE_ACCEPTANCE_PROOF_IDS.has(sourceId)
    ? {
      sourceId,
      runUrl:"https://github.com/HamUniversal/Einsteinminds/blob/engineering/gea-export-server-sources-acceptance-20270102/scripts/test-gea-export-server-source-ownership.sql",
      verifiedAt:"2027-01-02T11:59:40.454Z",
      acceptanceProjectRef:"vtxgzbpywzfsxuqrbcfn",
      integrationTestGitSha:"97f1245edfba74226922d946c08bd5b1161188c4",
      scope:"Live Acceptance two-owner transaction: profile, Classic/cloud workspace snapshot, saved-resource reconstruction, Ask usage, entitlements, PayPal metadata, institutional requests, provider directory submissions, and resource-contribution submissions/items/audit are owner-filtered; counterparty markers rejected; all fixture rows rolled back and zero residue independently read back."
    }
    : null;
  const proofSha256 = sourceId === "age_assurance_records"
    ? "9b8c6360da5d8a47f347c0c7bdff4234c5f864f877bd2e32212bcbdf75664e88"
    : sourceId === "tenant_relationships"
    ? "fbd560010819499488d13226b23e469e843aa43bd12ee42b780096cc65501c43"
    : sourceId === "learning_evidence_and_consent"
    ? "b1f261f2a5a863999e234f0086f99f5918261bdef6009cbc42cba08e5dcb0677"
    : SERVER_SOURCE_ACCEPTANCE_PROOF_SHA256[sourceId] || null;
  const proof = proofDescriptor ? Object.freeze({
    verified:true,
    independentlyVerified:true,
    environment:proofDescriptor.environment || "acceptance",
    reference:proofDescriptor.reference || proofDescriptor.runUrl,
    sha256:proofSha256,
    verifiedAt:proofDescriptor.verifiedAt,
    result:proofDescriptor.result || "source_scope_verified",
    sourceId,
    proofDescriptor
  }) : null;
  return Object.freeze({
    sourceId,classification,requiredForExport,exportReadiness,deletionCategory,deletionDisposition,recoveryComponent,
    exportEvidence:proof
  });
});

const CATEGORY_SCOPES = [
  ["age_assurance_records","staging_only"],["ask_usage","production"],["auth_identity","production"],
  ["cloud_workspace","production"],["device_unscoped_resource_state","device"],["entitlements","production"],
  ["external_ai_processors","external"],["institutional_access_request","production"],
  ["learning_evidence_and_consent","production_schema_empty_capture_disabled"],["managed_auth_security_artifacts","production"],
  ["ordinary_device_preferences","device"],["outbound_events","production"],
  ["parent_managed_device_state","device"],["paypal_subscription_metadata","production"],
  ["paypal_webhook_ledger","production"],["profile","production"],
  ["provider_directory_submission","production"],["resource_contribution_submission","production"],
  ["runtime_logs","external"],["shared_catalogue","production"],["storage_and_backups","external"],
  ["tenant_relationships","production_schema_empty"]
];
const CLOSURE_CATEGORIES = Object.freeze(CATEGORY_SCOPES.map(([categoryKey,environmentScope]) => Object.freeze({
  categoryKey,environmentScope,required:true,dispositionStatus:"not_verified",evidence:null
})));

export const ACCOUNT_CLOSURE_DESTINATIONS = Object.freeze([
  Object.freeze({destination:"paypal_subscription_cancel",categoryKey:"paypal_subscription_metadata",readiness:"sandbox_synthetic_only",productionReady:false,blockedCode:"paypal_production_adapter_not_configured",evidence:null}),
  Object.freeze({destination:"processor_disposition",categoryKey:"external_ai_processors",readiness:"not_configured",productionReady:false,blockedCode:"processor_deletion_adapter_not_configured",evidence:null}),
  Object.freeze({destination:"log_disposition",categoryKey:"runtime_logs",readiness:"not_configured",productionReady:false,blockedCode:"log_deletion_adapter_not_configured",evidence:null}),
  Object.freeze({destination:"backup_inventory",categoryKey:"storage_and_backups",readiness:"not_configured",productionReady:false,blockedCode:"backup_inventory_adapter_not_configured",evidence:null}),
  Object.freeze({destination:"tombstone_publish",categoryKey:"auth_identity",readiness:"not_configured",productionReady:false,blockedCode:"tombstone_storage_adapter_not_configured",evidence:null})
]);
export const PRODUCTION_ACCOUNT_CLOSURE_SCHEMA_FOUNDATION = Object.freeze({
  status:"verified_deployed",
  migrationVersion:"20261227170950",
  migrationName:"r42_prod_account_closure_persistence_v1",
  privateTables:14,
  privateTablesWithRls:14,
  invokerRightsFunctions:10,
  anonOrAuthenticatedTableGrants:0,
  closureOperations:0,
  unresolvedOutboxItems:0,
  completionReceipts:0,
  runtimeFlags:Object.freeze({
    requestEndpointEnabled:false,
    outboxWorkerEnabled:false,
    providerAdaptersEnabled:false,
    authIdentityDeletionEnabled:false
  }),
  limitation:"Persistence schema only. No account closure request is accepted, no provider is contacted and no identity is deleted."
});
export const PROCESSOR_DISPOSITION_TARGETS = Object.freeze([
  Object.freeze({providerKey:"groq",providerName:"Groq",endpointHost:"api.groq.com",providerAccountRef:null,dataCategory:"Tutor prompts and generated completions sent for inference",adapterDestination:"processor_disposition",readiness:"provider_policy_and_receipt_unverified",productionReady:false,evidence:null}),
  Object.freeze({providerKey:"cloudflare_workers_ai",providerName:"Cloudflare Workers AI",endpointHost:"api.cloudflare.com",providerAccountRef:null,dataCategory:"Tutor model prompts/completions and voice synthesis requests",adapterDestination:"processor_disposition",readiness:"provider_policy_and_receipt_unverified",productionReady:false,evidence:null}),
  Object.freeze({providerKey:"openai_realtime",providerName:"OpenAI Realtime API",endpointHost:"api.openai.com",providerAccountRef:null,dataCategory:"Realtime voice session payloads and outputs",adapterDestination:"processor_disposition",readiness:"provider_policy_and_receipt_unverified",productionReady:false,evidence:null})
]);

const POST_COMPLETION_ACTIONS = Object.freeze([
  Object.freeze({action:"auth_identity_delete",readiness:"synthetic_staging_only_after_receipt",productionReady:false,evidence:null})
]);
const RECOVERY_COMPONENTS = Object.freeze([
  ["repository_source_and_release_artifacts","Candidate source is versioned in Git; deployed artifact archive is not verified","not_rehearsed"],
  ["hostinger_application_files","Hostinger 2027-01-02 files snapshot archive 1af512056af0bbc9f4ec02c2fecf11ec / snapshot 6b35c310 (375,292,452 bytes) is present; restore history is empty. Hostinger exposes the snapshot through a restore API that overwrites the original account paths; no isolated target restore has been performed.","not_rehearsed"],
  ["hostinger_databases","Hostinger 2027-01-02 database snapshots exist: u715692369_db_Lez7SWWI.20270102083405.sql.gz (snapshot e86286a8, 23,699 bytes) and u715692369_TheSuperTalent.20270102083405.sql.gz (snapshot 14b07dec, 1,420 bytes). Restore history is empty; restore replaces the original database, and no isolated restore target has been used.","not_rehearsed"],
  ["supabase_database","The 2026-12-27 backup-supabase-free-tier.sh package contains application roles/schema/data, a separate PostgreSQL 17 `auth-storage-data.sql` Auth/Storage data dump, an Auth/Storage schema inspection artifact (not a wholesale restore script), Storage object bytes, lifecycle inventory and the archived 2026-12-25 production Edge Function source bundle. Package SHA-256 and AES-256 disk-image/read-only mount verification passed; an encrypted Dropbox copy exists (4,595,712 bytes). The passphrase is not available in the current recovery context, so the image has not been opened and no isolated production-data restore has been performed.","encrypted_backup_present_not_unlocked_or_restored"],
  ["supabase_auth_data","Auth users, password hashes, MFA factor secrets and session/refresh-token rows are included in the separate auth-storage-data.sql artifact inside the encrypted 2026-12-27 Supabase package. The package remains locked; no isolated Auth restore or post-restore login/session validation has passed.","not_rehearsed"],
  ["client_device_state","Device-local state is not covered by the server-side database backup","not_covered"],
  ["supabase_storage_metadata","Storage bucket/object metadata rows are included in auth-storage-data.sql. Current production readback is zero buckets and zero objects; no isolated restore has been performed.","not_rehearsed"],
  ["supabase_storage_object_bytes","The backup helper separately downloads Storage object bytes and records per-object SHA-256 in the package manifest and outer checksum list. Current production readback is zero buckets and zero objects, so the production package contained no Storage object bytes; non-empty object restore has not been exercised.","not_rehearsed"],
  ["supabase_edge_function_source","Exact Production provider readback on 2027-01-03 captured all 18 active Edge Function sources in supabase/releases/production-edge-functions-2027-01-03/ as three source bundles plus a manifest with deployed versions, provider bundle SHA-256 values and verify_jwt settings. Common embedded credential patterns were checked; no secret values were archived. This is current source preservation only: no isolated redeploy or full restore has passed.","current_source_archived_restore_not_rehearsed"],
  ["supabase_edge_function_configuration","Function configuration and restore procedure not verified","not_covered"],
  ["supabase_project_secrets","Secret values are excluded; secure re-provisioning inventory not verified","not_covered"],
  ["supabase_auth_provider_settings","Provider settings are not included in the database dump","not_covered"],
  ["platform_runtime_logs","Provider log inventory and export not verified","not_covered"],
  ["external_processor_state","Provider state and reconciliation records are not backed up","not_covered"],
  ["hosting_dns_domains_ssl","Six Hostinger DNS snapshots available; newest 200439842 from 2026-11-28. Current readback: SSL active through 2027-02-11, HTTPS redirect/CDN/cache enabled. DNS/SSL restore not rehearsed.","not_rehearsed"],
  ["aws_recovery_infrastructure","Acceptance workflow #23 (GitHub run 53300221140; PR #223) issued and revoked a session for the reserved synthetic Supabase Auth identity, used a separate short-lived broker JWT to assume the restricted AWS role, invoked the real recovery Lambda and verified a synthetic 22-category S3 tombstone by read-back, AES-256-GCM/KMS encryption and COMPLIANCE Object Lock. No personal-data fields, provider calls or Auth deletion occurred. This is standalone storage-worker evidence only: the Supabase request/outbox/bridge/database-receipt chain and a full platform restore remain unverified.","staging_object_readback_only"],
  ["kms_encryption_keys_and_policy","Staging role/policy exists; key governance and restore are not proven","not_rehearsed"],
  ["full_platform_restore_rehearsal","No end-to-end app/Supabase/Storage/provider/DNS restore","not_performed"]
].map(([component,currentCoverage,restoreProofStatus]) => Object.freeze({component,currentCoverage,restoreProofStatus,restoreEvidence:null})));

export const ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1 = Object.freeze({
  schemaVersion:ACCOUNT_DATA_LIFECYCLE_INVENTORY_VERSION,
  asOf:"2027-01-03",
  purpose:"Shared source, deletion, export and recovery inventory for GEA release assurance.",
  accountSources:Object.freeze(SOURCE_ROWS),
  productionClosureSchemaFoundation:PRODUCTION_ACCOUNT_CLOSURE_SCHEMA_FOUNDATION,
  closureCategories:CLOSURE_CATEGORIES,
  closureDestinations:ACCOUNT_CLOSURE_DESTINATIONS,
  processorDispositionTargets:PROCESSOR_DISPOSITION_TARGETS,
  postCompletionActions:POST_COMPLETION_ACTIONS,
  recoveryComponents:RECOVERY_COMPONENTS
});
export const ACCOUNT_EXPORT_SOURCE_IDS = Object.freeze(SOURCE_ROWS.map(source => source.sourceId));

function hasRequiredRetentionEvidence(evidence) {
  return evidence?.result !== "retained" || (
    typeof evidence.retentionExpiryAt === "string"
    && Number.isFinite(Date.parse(evidence.retentionExpiryAt))
    && Date.parse(evidence.retentionExpiryAt) > Date.parse(evidence.verifiedAt)
    && typeof evidence.retentionBasisCode === "string"
    && evidence.retentionBasisCode.trim().length > 0
  );
}

function hasIndependentEvidence(evidence, environment, allowedResults = null) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return false;
  if (evidence.verified !== true || evidence.independentlyVerified !== true) return false;
  if (evidence.environment !== environment) return false;
  if (typeof evidence.reference !== "string" || !evidence.reference.trim()) return false;
  if (!/^[a-f0-9]{64}$/.test(evidence.sha256 || "")) return false;
  if (typeof evidence.verifiedAt !== "string") return false;
  const verifiedAtMs = Date.parse(evidence.verifiedAt);
  if (!Number.isFinite(verifiedAtMs) || verifiedAtMs > Date.now() + 5 * 60 * 1000) return false;
  if (allowedResults && !allowedResults.includes(evidence.result)) return false;
  return true;
}

export function assessAccountDataLifecycleReadiness(inventory = ACCOUNT_DATA_LIFECYCLE_INVENTORY_V1) {
  const pendingCategories = inventory.closureCategories
    .filter(category => category.required && (
      category.dispositionStatus !== "verified"
      || !hasIndependentEvidence(category.evidence, "production", ["deleted", "retained", "not_applicable"])
      || category.evidence?.categoryKey !== category.categoryKey
      || category.evidence?.disposition !== category.evidence?.result
      || !hasRequiredRetentionEvidence(category.evidence)
    ))
    .map(category => category.categoryKey);

  const pendingAdapters = inventory.closureDestinations
    .filter(adapter => adapter.productionReady !== true
      || !hasIndependentEvidence(adapter.evidence, "production", ["completed", "not_applicable"])
      || adapter.evidence?.destination !== adapter.destination
      || adapter.evidence?.categoryKey !== adapter.categoryKey
    )
    .map(adapter => adapter.destination);

  const pendingProcessors = inventory.processorDispositionTargets
    .filter(target => {
      const evidence = target.evidence;
      const retainedEvidenceValid = hasRequiredRetentionEvidence(evidence);
      const accountBindingValid = typeof target.providerAccountRef === "string"
        && target.providerAccountRef.trim().length > 0
        && evidence?.providerAccountRef === target.providerAccountRef;
      const providerEvidenceValid = hasIndependentEvidence(
        evidence,
        "production",
        ["deleted", "retained", "not_applicable", "non_retention_verified"],
      )
        && evidence.providerKey === target.providerKey
        && evidence.providerName === target.providerName
        && evidence.endpointHost === target.endpointHost
        && evidence.dataCategory === target.dataCategory
        && typeof evidence.providerRequestId === "string"
        && evidence.providerRequestId.trim().length > 0
        && evidence.disposition === evidence.result
        && accountBindingValid
        && retainedEvidenceValid;
      return target.productionReady !== true || !providerEvidenceValid;
    })
    .map(target => target.providerKey);

  const pendingFinalizers = inventory.postCompletionActions
    .filter(action => action.productionReady !== true
      || !hasIndependentEvidence(action.evidence, "production", ["deleted_and_absence_verified"])
      || action.evidence?.action !== action.action
    )
    .map(action => action.action);

  const pendingSources = inventory.accountSources
    .filter(source => source.requiredForExport && (
      source.exportReadiness !== "complete"
      || !hasIndependentEvidence(source.exportEvidence, "acceptance", ["source_scope_verified"])
      || source.exportEvidence?.sourceId !== source.sourceId
    ))
    .map(source => source.sourceId);

  const pendingComponents = inventory.recoveryComponents
    .filter(component => component.restoreProofStatus !== "verified"
      || !hasIndependentEvidence(component.restoreEvidence, "isolated_recovery", ["restore_verified"])
      || component.restoreEvidence?.component !== component.component
    )
    .map(component => component.component);

  return {
    deletion: {
      ready: pendingCategories.length === 0
        && pendingAdapters.length === 0
        && pendingProcessors.length === 0
        && pendingFinalizers.length === 0,
      pendingCategories,
      pendingAdapters,
      pendingProcessors,
      pendingFinalizers,
    },
    export: { ready: pendingSources.length === 0, pendingSources },
    recovery: { ready: pendingComponents.length === 0, pendingComponents },
  };
}
