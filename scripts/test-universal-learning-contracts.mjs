import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateDomainPack,
  validateLearningEvidenceEvent,
  LEARNING_DOMAIN_SCHEMA_VERSION,
  LEARNING_EVIDENCE_SCHEMA_VERSION,
} from "../supabase/functions/_shared/universal-learning-contracts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = name => JSON.parse(fs.readFileSync(path.join(root, "schemas", name), "utf8"));
const domainSchema = readJson("learning-domain-pack-v1.schema.json");
const evidenceSchema = readJson("learning-evidence-event-v1.schema.json");
const evidenceSchemaV11 = readJson("learning-evidence-event-v1.1.schema.json");
assert.equal(domainSchema.$id, "https://einsteinminds.com/schemas/learning-domain-pack-v1.schema.json");
assert.equal(evidenceSchema.$id, "https://einsteinminds.com/schemas/learning-evidence-event-v1.schema.json");
assert.equal(evidenceSchemaV11.$id, "https://einsteinminds.com/schemas/learning-evidence-event-v1.1.schema.json");
assert.equal(evidenceSchemaV11.properties.schemaVersion.const, "1.1.0");
assert.equal(LEARNING_DOMAIN_SCHEMA_VERSION, "1.0.0");
assert.equal(LEARNING_EVIDENCE_SCHEMA_VERSION, "1.1.0");

function domainPack(overrides = {}) {
  return {
    schemaVersion: "1.0.0",
    packId: "english-reading-vocabulary",
    packVersion: "0.1.0",
    title: "English Reading and Vocabulary",
    description: "Contract fixture only; not a publishable curriculum pack.",
    lifecycle: "draft",
    domain: { subjectArea: "reading-literacy", contexts: ["primary", "adult"], languages: ["en"] },
    frameworks: [{
      frameworkId: "em-internal",
      title: "Einstein Minds internal reference",
      version: "1.0.0",
      authority: "internal",
      licenseStatement: "Internal reference only; no external standard claim."
    }],
    competencies: [
      {
        competencyId: "identify-main-idea",
        title: "Identify the main idea",
        objective: "Identify the central idea in a short text.",
        prerequisiteIds: [],
        frameworkMappings: [],
        assessmentMethods: ["constructed-response-v1"],
        instructionalStrategies: ["model", "guided-practice"]
      },
      {
        competencyId: "support-main-idea",
        title: "Support the main idea",
        objective: "Select a relevant detail that supports the main idea.",
        prerequisiteIds: ["identify-main-idea"],
        frameworkMappings: [{
          frameworkId: "em-internal",
          frameworkVersion: "1.0.0",
          competencyId: "internal-main-idea-support",
          mappingConfidence: "unreviewed"
        }],
        assessmentMethods: ["constructed-response-v1"],
        instructionalStrategies: ["worked-example", "retrieval-practice"]
      }
    ],
    contentRights: {
      status: "pending_review",
      sources: [{ sourceRef: "source-pending-review", rightsType: "pending_review" }]
    },
    instructionalPolicy: {
      policyId: "em-adaptive-reading",
      version: "1.0.0",
      allowedStrategies: ["model", "guided-practice", "retrieval-practice"],
      answerPolicy: "adaptive"
    },
    safety: {
      reviewStatus: "not_reviewed",
      externalResourcePolicy: "approved_only",
      ageAppropriate: false,
      prohibitedCapabilities: ["unrestricted-web"]
    },
    evaluation: {
      status: "not_run",
      testSuiteId: "english-reading-smoke",
      testSuiteVersion: "1.0.0",
      caseCount: 0,
      lastRunAt: null
    },
    governance: { approvals: [] },
    ...overrides
  };
}

function evidenceEvent(overrides = {}) {
  return {
    schemaVersion: "1.0.0",
    eventId: "11111111-1111-4111-8111-111111111111",
    eventType: "assessment",
    learnerRef: "learner-pseudonym-001",
    tenantRef: "tenant-pseudonym-001",
    occurredAt: "2026-12-13T18:00:00.000Z",
    sessionRef: "session-opaque-001",
    domainPackRef: { packId: "english-reading-vocabulary", packVersion: "0.1.0" },
    competencyRefs: [{
      framework: "em-internal",
      frameworkVersion: "1.0.0",
      competencyId: "identify-main-idea"
    }],
    activityRef: { activityId: "short-reading-check", activityVersion: "1.0.0" },
    observation: {
      responseRef: "protected-response-object-01",
      outcome: "correct",
      supportLevel: "none",
      independence: "independent",
      independenceBasis: "server_assessment_lifecycle"
    },
    assessment: {
      methodId: "constructed-response-v1",
      methodVersion: "1.0.0",
      assessorType: "tutor_assisted",
      reviewStatus: "automatic"
    },
    provenance: {
      source: "tutor",
      policyVersion: "tutor-policy-1.0.0",
      domainPackVersion: "0.1.0",
      correlationRef: "trace-opaque-0001"
    },
    purposeScope: {
      purposeId: "longitudinal-learning-evidence",
      decisionRef: "consent-decision-opaque-001",
      policyVersion: "1.0.0",
      authorityRef: "authority-opaque-001"
    },
    ...overrides
  };
}

const draftResult = validateDomainPack(domainPack());
const unexpectedDomainField = domainPack();
unexpectedDomainField.domain.internalDebugFlag = true;
assert.ok(validateDomainPack(unexpectedDomainField).errors.some(e => e.code === "unexpected_field"));

const malformedMappingArray = domainPack();
malformedMappingArray.competencies[0].frameworkMappings = "not-an-array";
assert.equal(validateDomainPack(malformedMappingArray).valid, false, "Malformed arrays must fail closed without throwing.");

const malformedApprovalArray = domainPack();
malformedApprovalArray.governance.approvals = { role: "domain_expert" };
assert.equal(validateDomainPack(malformedApprovalArray).valid, false, "Malformed approval collections must fail closed.");
assert.equal(draftResult.valid, true, JSON.stringify(draftResult.errors));
assert.equal(validateDomainPack(null).valid, false);

const unknownPrerequisite = domainPack();
unknownPrerequisite.competencies[0].prerequisiteIds = ["missing-competency"];
assert.ok(validateDomainPack(unknownPrerequisite).errors.some(e => e.code === "unknown_prerequisite"));

const cycle = domainPack();
cycle.competencies[0].prerequisiteIds = ["support-main-idea"];
assert.ok(validateDomainPack(cycle).errors.some(e => e.code === "prerequisite_cycle"));

const duplicateId = domainPack();
duplicateId.competencies[1].competencyId = "identify-main-idea";
assert.ok(validateDomainPack(duplicateId).errors.some(e => e.code === "duplicate_competency"));

const badFrameworkMap = domainPack();
badFrameworkMap.competencies[1].frameworkMappings[0].frameworkId = "unregistered";
assert.ok(validateDomainPack(badFrameworkMap).errors.some(e => e.code === "unknown_framework"));

const pilotWithoutGates = domainPack({ lifecycle: "pilot" });
assert.ok(validateDomainPack(pilotWithoutGates).errors.some(e => e.code === "release_rights_gate"));
assert.ok(validateDomainPack(pilotWithoutGates).errors.some(e => e.code === "release_safety_gate"));
assert.ok(validateDomainPack(pilotWithoutGates).errors.some(e => e.code === "release_evaluation_gate"));

const readyPilot = domainPack({
  lifecycle: "pilot",
  contentRights: { status: "cleared", sources: [{ sourceRef: "original-content-set", rightsType: "original", reviewedAt: "2026-12-13T10:00:00.000Z" }] },
  safety: { reviewStatus: "approved", externalResourcePolicy: "approved_only", ageAppropriate: true, prohibitedCapabilities: ["unrestricted-web"] },
  evaluation: { status: "passed", testSuiteId: "english-reading-smoke", testSuiteVersion: "1.0.0", caseCount: 12, lastRunAt: "2026-12-13T10:00:00.000Z" },
  governance: { approvals: ["domain_expert", "learning_science", "content_rights", "safety_privacy"].map(role => ({ role, approvalRef: "approval-" + role, approvedAt: "2026-12-13T10:00:00.000Z" })) }
});
assert.equal(validateDomainPack(readyPilot).valid, true, JSON.stringify(validateDomainPack(readyPilot).errors));

const readyProduction = domainPack({
  ...readyPilot,
  lifecycle: "production",
  governance: {
    approvals: ["domain_expert", "learning_science", "content_rights", "safety_privacy", "platform_architecture", "ai_quality"]
      .map(role => ({ role, approvalRef: "approval-" + role, approvedAt: "2026-12-13T10:00:00.000Z" }))
  }
});
assert.equal(validateDomainPack(readyProduction).valid, true, JSON.stringify(validateDomainPack(readyProduction).errors));
const productionMissingAI = { ...readyProduction, governance: { approvals: readyProduction.governance.approvals.filter(x => x.role !== "ai_quality") } };
assert.ok(validateDomainPack(productionMissingAI).errors.some(e => e.code === "missing_production_approval"));

const eventResult = validateLearningEvidenceEvent(evidenceEvent());
assert.equal(eventResult.valid, true, JSON.stringify(eventResult.errors));
const eventV11 = evidenceEvent();
eventV11.schemaVersion = "1.1.0";
eventV11.provenance.policyRef = "ask-einstein-tutor-policy";
eventV11.purposeScope.policyRef = "r42-learning-record-v1";
assert.equal(validateLearningEvidenceEvent(eventV11).valid, true, JSON.stringify(validateLearningEvidenceEvent(eventV11).errors));
const eventV11MissingPurposePolicyRef = structuredClone(eventV11);
delete eventV11MissingPurposePolicyRef.purposeScope.policyRef;
assert.ok(validateLearningEvidenceEvent(eventV11MissingPurposePolicyRef).errors.some(e => e.path === "$.purposeScope.policyRef"));
const eventV11MissingTutorPolicyRef = structuredClone(eventV11);
delete eventV11MissingTutorPolicyRef.provenance.policyRef;
assert.ok(validateLearningEvidenceEvent(eventV11MissingTutorPolicyRef).errors.some(e => e.path === "$.provenance.policyRef"));
assert.equal(validateLearningEvidenceEvent(null).valid, false);

const unexpectedEventField = evidenceEvent();
unexpectedEventField.observation.answer_text = "raw learner text";
assert.ok(validateLearningEvidenceEvent(unexpectedEventField).errors.some(e => e.code === "unexpected_field"));
assert.ok(validateLearningEvidenceEvent(unexpectedEventField).errors.some(e => e.code === "prohibited_personal_field"));

const directIdentifierRef = evidenceEvent({
  purposeScope: { ...evidenceEvent().purposeScope, decisionRef: "learner@example.com" }
});
assert.ok(validateLearningEvidenceEvent(directIdentifierRef).errors.some(e => e.code === "invalid_opaque_reference"));

const rawAnswer = evidenceEvent({ learnerAnswer: "private learner text" });
assert.ok(validateLearningEvidenceEvent(rawAnswer).errors.some(e => e.code === "prohibited_personal_field"));

const modelOnlyIndependence = evidenceEvent({
  observation: { ...evidenceEvent().observation, independenceBasis: "unknown" }
});
assert.ok(validateLearningEvidenceEvent(modelOnlyIndependence).errors.some(e => e.code === "unproven_independence"));

const unsupportedIndependent = evidenceEvent({
  observation: { ...evidenceEvent().observation, independence: "independent", independenceBasis: "unknown" }
});
assert.ok(validateLearningEvidenceEvent(unsupportedIndependent).errors.some(e => e.code === "unproven_independence"));

const supportedAsIndependent = evidenceEvent({
  observation: { ...evidenceEvent().observation, supportLevel: "hint", independence: "independent" }
});
assert.ok(validateLearningEvidenceEvent(supportedAsIndependent).errors.some(e => e.code === "unproven_independence"));

const mismatchedPackVersion = evidenceEvent({
  provenance: { ...evidenceEvent().provenance, domainPackVersion: "0.2.0" }
});
assert.ok(validateLearningEvidenceEvent(mismatchedPackVersion).errors.some(e => e.code === "domain_version_mismatch"));

const inference = evidenceEvent({
  eventType: "inference",
  observation: undefined,
  assessment: undefined,
  inference: {
    algorithmId: "transparent-status-rules",
    algorithmVersion: "1.0.0",
    estimatedState: "developing",
    confidence: "not_calibrated",
    evidenceEventRefs: ["event-ref-0001"]
  }
});
assert.equal(validateLearningEvidenceEvent(inference).valid, true, JSON.stringify(validateLearningEvidenceEvent(inference).errors));

const inferenceWithoutEvidence = { ...inference, inference: { ...inference.inference, evidenceEventRefs: [] } };
assert.ok(validateLearningEvidenceEvent(inferenceWithoutEvidence).errors.some(e => e.code === "evidence_refs_required"));

const attestation = evidenceEvent({
  eventType: "attestation",
  observation: undefined,
  assessment: undefined,
  attestation: {
    issuerRef: "issuer-school-001",
    credentialRef: "credential-opaque-001",
    criteriaRef: "programme-completion-v1",
    status: "issued"
  }
});
assert.equal(validateLearningEvidenceEvent(attestation).valid, true, JSON.stringify(validateLearningEvidenceEvent(attestation).errors));

const missingConsent = evidenceEvent({ purposeScope: undefined });
assert.ok(validateLearningEvidenceEvent(missingConsent).errors.some(e => e.code === "purpose_scope_required"));

console.log("Universal learning contracts: domain packs, prerequisite DAGs, lifecycle gates, evidence types, privacy and provenance checks passed.");
