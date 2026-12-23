import assert from "node:assert/strict";
import { prepareR42UniversalEvidenceEvent } from "../supabase/functions/_shared/r42-universal-evidence-adapter.mjs";
import { validateLearningEvidenceEvent } from "../supabase/functions/_shared/universal-learning-contracts.mjs";

const sourceEvent = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  consent_event_id: "33333333-3333-4333-8333-333333333333",
  thread_id: "private-thread-id-must-not-export",
  subject_area: "mathematics",
  concept_key: "math.fraction.equivalence",
  concept: "Equivalent fractions",
  event_type: "check_assessed",
  outcome: "correct",
  independence: "independent",
  independence_basis: "server_assessment_lifecycle",
  support_level: "none",
  assessment_key: "a".repeat(64),
  context_key: "b".repeat(64),
  attempt_key: "c".repeat(64),
  occurred_at: "2026-12-13T18:00:00.000Z",
  source: "tutor_check",
  schema_version: 1,
};

function releasedPack() {
  const roles = ["domain_expert", "learning_science", "content_rights", "safety_privacy"];
  return {
    schemaVersion: "1.0.0",
    packId: "math-fractions-reviewed",
    packVersion: "1.0.0",
    title: "Reviewed mathematics fractions pack",
    description: "A deterministic adapter test fixture; not a production curriculum.",
    lifecycle: "pilot",
    domain: { subjectArea: "mathematics", contexts: ["primary"], languages: ["en"] },
    frameworks: [{
      frameworkId: "em-internal",
      title: "Einstein Minds internal competency registry",
      version: "1.0.0",
      authority: "internal",
      licenseStatement: "Synthetic test fixture only."
    }],
    competencies: [{
      competencyId: "fraction-equivalence",
      title: "Equivalent fractions",
      objective: "Recognize equivalent representations of a fraction.",
      prerequisiteIds: [],
      frameworkMappings: [{
        frameworkId: "em-internal",
        frameworkVersion: "1.0.0",
        competencyId: "fraction-equivalence-v1",
        mappingConfidence: "high"
      }],
      assessmentMethods: ["fraction-equivalence-check-v1"],
      instructionalStrategies: ["worked-example", "retrieval-practice"]
    }],
    contentRights: {
      status: "cleared",
      sources: [{
        sourceRef: "synthetic-original-content",
        rightsType: "original",
        reviewedAt: "2026-12-13T10:00:00.000Z"
      }]
    },
    instructionalPolicy: {
      policyId: "fraction-tutor-policy",
      version: "1.0.0",
      allowedStrategies: ["worked-example", "retrieval-practice"],
      answerPolicy: "adaptive"
    },
    safety: {
      reviewStatus: "approved",
      externalResourcePolicy: "approved_only",
      ageAppropriate: true,
      prohibitedCapabilities: ["unrestricted-web"]
    },
    evaluation: {
      status: "passed",
      testSuiteId: "fraction-adapter-fixture",
      testSuiteVersion: "1.0.0",
      caseCount: 6,
      lastRunAt: "2026-12-13T10:00:00.000Z"
    },
    governance: {
      approvals: roles.map(role => ({
        role,
        approvalRef: "approval-" + role,
        approvedAt: "2026-12-13T10:00:00.000Z"
      }))
    }
  };
}

function completeInput(overrides = {}) {
  const pack = releasedPack();
  return {
    sourceEvent: structuredClone(sourceEvent),
    projectionEventId: "55555555-5555-4555-8555-555555555555",
    consentDecision: {
      id: sourceEvent.consent_event_id,
      user_id: sourceEvent.user_id,
      actor_type: "self",
      decision: "granted",
      purpose: "longitudinal_learning_evidence",
      consent_policy_version: "r42-learning-record-v1",
      created_at: "2026-12-13T17:00:00.000Z",
      isLatest: true,
      eligibilityVerified: true
    },
    identityMapping: {
      userId: sourceEvent.user_id,
      status: "active",
      purpose: "universal-learning-evidence",
      tenantRef: "tenant-pseudonym-001",
      learnerRef: "learner-pseudonym-001",
      mappingRef: "identity-map-001",
      keyVersion: "key-version-1"
    },
    tenantAuthority: {
      subjectUserId: sourceEvent.user_id,
      learnerRef: "learner-pseudonym-001",
      decision: "allowed",
      current: true,
      tenantRef: "tenant-pseudonym-001",
      decisionRef: "44444444-4444-4444-8444-444444444444",
      authorityRef: "tenant-role-grant-001"
    },
    tenantDisclosure: {
      id: "44444444-4444-4444-8444-444444444444",
      user_id: sourceEvent.user_id,
      tenant_ref: "tenant-pseudonym-001",
      actor_user_id: sourceEvent.user_id,
      actor_type: "self",
      decision: "granted",
      purpose: "institutional-learning-evidence-disclosure",
      policy_ref: "r42-institution-disclosure-v1",
      policy_version: "1.0.0",
      notice_sha256: "d".repeat(64),
      created_at: "2026-12-13T17:30:00.000Z",
      isLatest: true
    },
    domainPack: pack,
    competencyMapping: {
      status: "approved",
      sourceSubjectArea: "mathematics",
      sourceConceptKey: "math.fraction.equivalence",
      packId: pack.packId,
      packVersion: pack.packVersion,
      competencyId: "fraction-equivalence",
      frameworkId: "em-internal",
      frameworkVersion: "1.0.0",
      frameworkCompetencyId: "fraction-equivalence-v1",
      mappingConfidence: "high",
      reviewRef: "crosswalk-review-001",
      approvedAt: "2026-12-13T10:00:00.000Z",
      effectiveFrom: "2026-12-13T10:00:00.000Z"
    },
    purposePolicyMapping: {
      status: "approved",
      sourcePolicyRef: "r42-institution-disclosure-v1",
      tenantRef: "tenant-pseudonym-001",
      purposeId: "institutional-learning-evidence-disclosure",
      policyVersion: "1.0.0",
      noticeSha256: "d".repeat(64),
      reviewRef: "purpose-policy-review-001",
      approvedAt: "2026-12-13T10:00:00.000Z",
      effectiveFrom: "2026-12-13T10:00:00.000Z"
    },
    tutorProvenance: {
      verified: true,
      source: "tutor",
      policyVersion: "52.0.0",
      policyRef: "tutor-policy-r52-adaptive-cadence",
      executionRef: "tutor-execution-trace-001"
    },
    ...overrides
  };
}

const ready = prepareR42UniversalEvidenceEvent(completeInput());
assert.equal(ready.status, "ready");
assert.equal(ready.adapterVersion, "0.3.0");
assert.equal(ready.event.schemaVersion, "1.1.0");
assert.equal(ready.event.eventId, "55555555-5555-4555-8555-555555555555");
assert.notEqual(ready.event.eventId, sourceEvent.id);
assert.equal(validateLearningEvidenceEvent(ready.event).valid, true);
assert.equal(ready.event.eventType, "observation");
assert.equal(ready.event.purposeScope.decisionRef, "44444444-4444-4444-8444-444444444444");
assert.equal(ready.event.purposeScope.policyRef, "r42-institution-disclosure-v1");
assert.equal(ready.event.purposeScope.policyVersion, "1.0.0");
assert.equal(ready.event.provenance.policyRef, "tutor-policy-r52-adaptive-cadence");
assert.equal(ready.event.tenantRef, "tenant-pseudonym-001");
assert.deepEqual(ready.event.competencyRefs, [{
  framework: "em-internal",
  frameworkVersion: "1.0.0",
  competencyId: "fraction-equivalence-v1"
}]);

const serialized = JSON.stringify(ready.event);
for (const forbidden of [
  sourceEvent.user_id,
  sourceEvent.id,
  sourceEvent.thread_id,
  sourceEvent.attempt_key,
  sourceEvent.assessment_key,
  sourceEvent.context_key,
  sourceEvent.concept
]) {
  assert.equal(serialized.includes(forbidden), false, "Canonical event must not expose " + forbidden);
}

const withdrawnDisclosure = completeInput();
withdrawnDisclosure.tenantDisclosure.decision = "withdrawn";
assert.equal(prepareR42UniversalEvidenceEvent(withdrawnDisclosure).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(withdrawnDisclosure).reasonCodes.includes("tenant_disclosure_not_current_same_subject_or_prior"));

const disclosureAfterEvent = completeInput();
disclosureAfterEvent.tenantDisclosure.created_at = "2026-12-13T18:30:00.000Z";
assert.equal(prepareR42UniversalEvidenceEvent(disclosureAfterEvent).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(disclosureAfterEvent).reasonCodes.includes("tenant_disclosure_not_current_same_subject_or_prior"));

const disclosureForAnotherTenant = completeInput();
disclosureForAnotherTenant.tenantDisclosure.tenant_ref = "tenant-another-school";
assert.equal(prepareR42UniversalEvidenceEvent(disclosureForAnotherTenant).status, "held");

const identityForWrongTenant = completeInput();
identityForWrongTenant.identityMapping.tenantRef = "tenant-another-school";
assert.equal(prepareR42UniversalEvidenceEvent(identityForWrongTenant).status, "held");

const missingProjectionId = completeInput();
missingProjectionId.projectionEventId = null;
assert.equal(prepareR42UniversalEvidenceEvent(missingProjectionId).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(missingProjectionId).reasonCodes.includes("tenant_scoped_projection_event_id_missing_or_invalid"));

const missingDisclosure = completeInput();
missingDisclosure.tenantDisclosure = null;
assert.equal(prepareR42UniversalEvidenceEvent(missingDisclosure).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(missingDisclosure).reasonCodes.includes("tenant_disclosure_decision_missing"));

const purposePolicyForWrongTenant = completeInput();
purposePolicyForWrongTenant.purposePolicyMapping.tenantRef = "tenant-another-school";
assert.equal(prepareR42UniversalEvidenceEvent(purposePolicyForWrongTenant).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(purposePolicyForWrongTenant).reasonCodes.includes("purpose_policy_mapping_unapproved_or_mismatched"));

const changedPolicyVersion = completeInput();
changedPolicyVersion.purposePolicyMapping.policyVersion = "2.0.0";
assert.equal(prepareR42UniversalEvidenceEvent(changedPolicyVersion).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(changedPolicyVersion).reasonCodes.includes("purpose_policy_mapping_unapproved_or_mismatched"));

const changedPolicyNoticeHash = completeInput();
changedPolicyNoticeHash.purposePolicyMapping.noticeSha256 = "e".repeat(64);
assert.equal(prepareR42UniversalEvidenceEvent(changedPolicyNoticeHash).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(changedPolicyNoticeHash).reasonCodes.includes("purpose_policy_mapping_unapproved_or_mismatched"));

const noAuthority = prepareR42UniversalEvidenceEvent(completeInput({ tenantAuthority: null }));
assert.equal(noAuthority.status, "held");
assert.ok(noAuthority.reasonCodes.includes("tenant_authority_decision_missing"));
assert.equal(noAuthority.event, null);

const mismatchedConsent = completeInput();
mismatchedConsent.consentDecision.user_id = "44444444-4444-4444-8444-444444444444";
assert.equal(prepareR42UniversalEvidenceEvent(mismatchedConsent).status, "held");

const draftPack = completeInput();
draftPack.domainPack.lifecycle = "draft";
assert.equal(prepareR42UniversalEvidenceEvent(draftPack).status, "held");

const unreviewedCrosswalk = completeInput();
unreviewedCrosswalk.competencyMapping.mappingConfidence = "unreviewed";
assert.equal(prepareR42UniversalEvidenceEvent(unreviewedCrosswalk).status, "held");

const tutorModelIndependence = completeInput();
tutorModelIndependence.sourceEvent.independence_basis = "tutor_model_assessment";
assert.equal(prepareR42UniversalEvidenceEvent(tutorModelIndependence).status, "held");
assert.ok(prepareR42UniversalEvidenceEvent(tutorModelIndependence).reasonCodes.includes("source_independence_basis_unmappable"));

const stagingLike = prepareR42UniversalEvidenceEvent({
  sourceEvent: structuredClone(sourceEvent),
  consentDecision: completeInput().consentDecision
});
assert.equal(stagingLike.status, "held");
assert.equal(stagingLike.event, null);
assert.ok(stagingLike.reasonCodes.includes("learner_identity_mapping_missing"));
assert.ok(stagingLike.reasonCodes.includes("tenant_authority_decision_missing"));
assert.ok(stagingLike.reasonCodes.includes("released_domain_pack_missing"));
assert.ok(stagingLike.reasonCodes.includes("reviewed_competency_crosswalk_missing"));
assert.ok(stagingLike.reasonCodes.includes("tutor_policy_provenance_missing"));

const wrongSource = completeInput();
wrongSource.sourceEvent.event_type = "diagnostic_item_assessed";
assert.equal(prepareR42UniversalEvidenceEvent(wrongSource).status, "held");

console.log("R42-to-Universal evidence adapter: approved mappings project safely; missing, mismatched or unreviewed inputs fail closed.");
