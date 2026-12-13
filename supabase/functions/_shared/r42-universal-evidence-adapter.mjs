import {
  validateDomainPack,
  validateLearningEvidenceEvent,
} from "./universal-learning-contracts.mjs";

export const R42_UNIVERSAL_EVIDENCE_ADAPTER_VERSION = "0.2.0";

const OPAQUE_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const OUTCOMES = new Set(["correct", "partial", "incorrect"]);
const SUPPORT_LEVELS = new Set(["none", "cue", "hint", "scaffold", "worked_example", "full_solution", "unknown"]);
const INDEPENDENCE = new Set(["independent", "supported", "unknown"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isOpaqueRef(value) {
  return typeof value === "string" && OPAQUE_REF.test(value) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function isDateTime(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}
function occurredBy(value, instant) {
  return isDateTime(value) && isDateTime(instant) && Date.parse(value) <= Date.parse(instant);
}
function held(sourceEvent, reasonCodes) {
  return {
    status: "held",
    adapterVersion: R42_UNIVERSAL_EVIDENCE_ADAPTER_VERSION,
    sourceEventRef: isRecord(sourceEvent) && UUID.test(sourceEvent.id || "") ? sourceEvent.id : null,
    reasonCodes: [...new Set(reasonCodes)],
    event: null,
  };
}

/**
 * Build a canonical event only when all required mappings come from explicit,
 * approved, server-resolved inputs. This function does not fetch those inputs,
 * persist projections, authorize access, or create pseudonyms.
 *
 * Every mapping object is expected to be produced by a trusted server-side
 * resolver. Browser-supplied values must never be passed as authoritative
 * identity, consent, tenant, policy, or curriculum mappings.
 */
export function prepareR42UniversalEvidenceEvent(input) {
  const reasons = [];
  const sourceEvent = input?.sourceEvent;
  const projectionEventId = input?.projectionEventId;
  const consent = input?.consentDecision;
  const identity = input?.identityMapping;
  const authority = input?.tenantAuthority;
  const disclosure = input?.tenantDisclosure;
  const pack = input?.domainPack;
  const competency = input?.competencyMapping;
  const purposePolicy = input?.purposePolicyMapping;
  const tutorPolicy = input?.tutorProvenance;

  if (!isRecord(sourceEvent)) {
    return held(sourceEvent, ["source_event_missing"]);
  }
  if (!UUID.test(sourceEvent.id || "") || !UUID.test(sourceEvent.user_id || "")
    || sourceEvent.schema_version !== 1
    || sourceEvent.event_type !== "check_assessed"
    || sourceEvent.source !== "tutor_check"
    || !isDateTime(sourceEvent.occurred_at)
    || !UUID.test(sourceEvent.consent_event_id || "")) {
    reasons.push("source_event_invalid_or_unsupported");
  }
  if (!OUTCOMES.has(sourceEvent.outcome)) reasons.push("source_outcome_unsupported");
  if (!SUPPORT_LEVELS.has(sourceEvent.support_level)) reasons.push("source_support_level_unsupported");
  if (!INDEPENDENCE.has(sourceEvent.independence)) reasons.push("source_independence_unsupported");
  if (!["unknown", "server_assessment_lifecycle"].includes(sourceEvent.independence_basis)) {
    reasons.push("source_independence_basis_unmappable");
  }
  if (sourceEvent.independence === "independent"
    && (sourceEvent.independence_basis !== "server_assessment_lifecycle" || sourceEvent.support_level !== "none")) {
    reasons.push("independence_not_server_verified");
  }
  if (sourceEvent.independence === "supported" && sourceEvent.support_level === "none") {
    reasons.push("support_independence_conflict");
  }

  if (!isRecord(consent)) {
    reasons.push("consent_decision_missing");
  } else {
    if (consent.id !== sourceEvent.consent_event_id
      || consent.user_id !== sourceEvent.user_id
      || consent.actor_type !== "self"
      || consent.decision !== "granted"
      || consent.purpose !== "longitudinal_learning_evidence"
      || consent.isLatest !== true
      || consent.eligibilityVerified !== true
      || !isOpaqueRef(consent.consent_policy_version)
      || !occurredBy(consent.created_at, sourceEvent.occurred_at)) {
      reasons.push("consent_decision_not_current_same_subject_or_prior");
    }
  }

  if (!isRecord(identity)) {
    reasons.push("learner_identity_mapping_missing");
  } else if (identity.userId !== sourceEvent.user_id
    || identity.status !== "active"
    || identity.purpose !== "universal-learning-evidence"
    || identity.tenantRef !== authority?.tenantRef
    || !isOpaqueRef(identity.learnerRef)
    || !isOpaqueRef(identity.mappingRef)
    || !isOpaqueRef(identity.keyVersion)) {
    reasons.push("learner_identity_mapping_unverified");
  }

  if (!isRecord(authority)) {
    reasons.push("tenant_authority_decision_missing");
  } else if (authority.subjectUserId !== sourceEvent.user_id
    || authority.learnerRef !== identity?.learnerRef
    || authority.decision !== "allowed"
    || authority.current !== true
    || !isOpaqueRef(authority.tenantRef)
    || !isOpaqueRef(authority.decisionRef)
    || !isOpaqueRef(authority.authorityRef)
    || authority.decisionRef !== disclosure?.id) {
    reasons.push("tenant_authority_decision_unverified_or_mismatched");
  }

  if (!isRecord(disclosure)) {
    reasons.push("tenant_disclosure_decision_missing");
  } else if (disclosure.user_id !== sourceEvent.user_id
    || disclosure.actor_user_id !== sourceEvent.user_id
    || disclosure.actor_type !== "self"
    || disclosure.decision !== "granted"
    || disclosure.purpose !== "institutional-learning-evidence-disclosure"
    || disclosure.tenant_ref !== authority?.tenantRef
    || disclosure.isLatest !== true
    || !UUID.test(disclosure.id || "")
    || !isOpaqueRef(disclosure.policy_ref)
    || !SEMVER.test(disclosure.policy_version || "")
    || !/^[a-f0-9]{64}$/.test(disclosure.notice_sha256 || "")
    || !occurredBy(disclosure.created_at, sourceEvent.occurred_at)) {
    reasons.push("tenant_disclosure_not_current_same_subject_or_prior");
  }

  let packValid = false;
  if (!isRecord(pack)) {
    reasons.push("released_domain_pack_missing");
  } else {
    const packResult = validateDomainPack(pack);
    packValid = packResult.valid && ["pilot", "production"].includes(pack.lifecycle);
    if (!packValid) reasons.push("domain_pack_not_release_approved");
    if (pack.domain?.subjectArea !== sourceEvent.subject_area) {
      reasons.push("domain_pack_subject_mismatch");
    }
  }

  let targetCompetency = null;
  if (!isRecord(competency)) {
    reasons.push("reviewed_competency_crosswalk_missing");
  } else {
    const eligibleCrosswalk = competency.status === "approved"
      && competency.sourceSubjectArea === sourceEvent.subject_area
      && competency.sourceConceptKey === sourceEvent.concept_key
      && competency.packId === pack?.packId
      && competency.packVersion === pack?.packVersion
      && ["high", "medium"].includes(competency.mappingConfidence)
      && isOpaqueRef(competency.reviewRef)
      && isDateTime(competency.approvedAt)
      && isDateTime(competency.effectiveFrom)
      && occurredBy(competency.approvedAt, sourceEvent.occurred_at)
      && occurredBy(competency.effectiveFrom, sourceEvent.occurred_at);
    if (!eligibleCrosswalk || !packValid) {
      reasons.push("reviewed_competency_crosswalk_invalid_or_not_effective");
    } else {
      const candidate = pack.competencies?.find(item => item?.competencyId === competency.competencyId);
      const frameworkMapping = candidate?.frameworkMappings?.find(item =>
        item?.frameworkId === competency.frameworkId
        && item?.frameworkVersion === competency.frameworkVersion
        && item?.competencyId === competency.frameworkCompetencyId
        && ["high", "medium"].includes(item?.mappingConfidence)
      );
      if (!candidate || !frameworkMapping) {
        reasons.push("competency_not_declared_in_released_pack");
      } else {
        targetCompetency = {
          framework: frameworkMapping.frameworkId,
          frameworkVersion: frameworkMapping.frameworkVersion,
          competencyId: frameworkMapping.competencyId,
        };
      }
    }
  }

  if (!isRecord(purposePolicy)) {
    reasons.push("purpose_policy_mapping_missing");
  } else if (purposePolicy.status !== "approved"
    || purposePolicy.sourcePolicyRef !== disclosure?.policy_ref
    || purposePolicy.tenantRef !== authority?.tenantRef
    || purposePolicy.purposeId !== "institutional-learning-evidence-disclosure"
    || purposePolicy.policyVersion !== disclosure?.policy_version
    || purposePolicy.noticeSha256 !== disclosure?.notice_sha256
    || !SEMVER.test(purposePolicy.policyVersion || "")
    || !isOpaqueRef(purposePolicy.reviewRef)
    || !isDateTime(purposePolicy.approvedAt)
    || !isDateTime(purposePolicy.effectiveFrom)
    || !occurredBy(purposePolicy.approvedAt, sourceEvent.occurred_at)
    || !occurredBy(purposePolicy.effectiveFrom, sourceEvent.occurred_at)) {
    reasons.push("purpose_policy_mapping_unapproved_or_mismatched");
  }

  if (!isRecord(tutorPolicy)) {
    reasons.push("tutor_policy_provenance_missing");
  } else if (tutorPolicy.verified !== true
    || tutorPolicy.source !== "tutor"
    || !SEMVER.test(tutorPolicy.policyVersion || "")
    || !isOpaqueRef(tutorPolicy.policyRef)
    || !isOpaqueRef(tutorPolicy.executionRef)) {
    reasons.push("tutor_policy_provenance_unverified");
  }

  if (!UUID.test(projectionEventId || "")) {
    reasons.push("tenant_scoped_projection_event_id_missing_or_invalid");
  }

  if (reasons.length) return held(sourceEvent, reasons);

  const event = {
    schemaVersion: "1.1.0",
    eventId: projectionEventId,
    eventType: "observation",
    learnerRef: identity.learnerRef,
    tenantRef: authority.tenantRef,
    occurredAt: sourceEvent.occurred_at,
    domainPackRef: {
      packId: pack.packId,
      packVersion: pack.packVersion,
    },
    competencyRefs: [targetCompetency],
    observation: {
      outcome: sourceEvent.outcome,
      supportLevel: sourceEvent.support_level,
      independence: sourceEvent.independence,
      independenceBasis: sourceEvent.independence_basis,
    },
    provenance: {
      source: "tutor",
      policyVersion: tutorPolicy.policyVersion,
      policyRef: tutorPolicy.policyRef,
      domainPackVersion: pack.packVersion,
      correlationRef: tutorPolicy.executionRef,
    },
    purposeScope: {
      purposeId: purposePolicy.purposeId,
      decisionRef: disclosure.id,
      policyVersion: purposePolicy.policyVersion,
      policyRef: disclosure.policy_ref,
      authorityRef: authority.authorityRef,
    },
  };

  const validation = validateLearningEvidenceEvent(event);
  if (!validation.valid) {
    return {
      ...held(sourceEvent, ["canonical_event_validation_failed"]),
      validationErrors: validation.errors.map(error => ({
        path: error.path,
        code: error.code,
      })),
    };
  }

  return {
    status: "ready",
    adapterVersion: R42_UNIVERSAL_EVIDENCE_ADAPTER_VERSION,
    sourceEventRef: sourceEvent.id,
    reasonCodes: [],
    event,
  };
}
