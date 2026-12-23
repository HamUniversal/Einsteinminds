const SUBJECT_AREAS = new Set([
  "mathematics", "physics", "chemistry", "biology", "earth-science",
  "computer-science", "robotics-engineering", "languages", "history-civics",
  "social-sciences", "literature", "arts-design", "economics-business",
  "health-education", "law-finance", "vocational", "reading-literacy",
  "interdisciplinary", "unspecified",
]);
const DOMAIN_LIFECYCLES = new Set(["draft", "review", "pilot", "production", "retired"]);
const CONTEXTS = new Set([
  "early_childhood", "primary", "middle_school", "secondary", "adult",
  "higher_education", "workforce", "mixed",
]);
const APPROVAL_ROLES = new Set([
  "domain_expert", "learning_science", "content_rights", "safety_privacy",
  "platform_architecture", "ai_quality",
]);
const EVENT_TYPES = new Set(["observation", "assessment", "inference", "attestation"]);
const OUTCOMES = new Set(["correct", "partial", "incorrect", "unscored"]);
const SUPPORT_LEVELS = new Set([
  "none", "cue", "hint", "scaffold", "worked_example", "full_solution", "unknown",
]);
const INDEPENDENCE = new Set(["independent", "supported", "unknown"]);
const INDEPENDENCE_BASES = new Set([
  "server_assessment_lifecycle", "teacher_verified", "external_assessment", "unknown",
]);
const SOURCES = new Set(["tutor", "teacher", "lms", "assessment", "partner", "learner"]);
const REVIEW_STATUS = new Set(["automatic", "human_reviewed", "pending"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const OPAQUE_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const FORBIDDEN_EVENT_KEYS = new Set([
  "email", "phone", "full_name", "display_name", "date_of_birth", "dob",
  "raw_text", "rawanswer", "response_text", "learnerresponse", "learner_answer", "learneranswer", "answer_text", "message", "prompt",
  "user_email", "guardian_email", "student_name",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isDateTime(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    && /^\d{4}-\d{2}-\d{2}T/.test(value);
}
function add(errors, path, code, message) {
  errors.push({ path, code, message });
}
function checkAllowedKeys(value, path, allowed, errors) {
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) add(errors, path + "." + key, "unexpected_field", "This field is not part of the versioned contract.");
  }
}
function requireString(value, path, errors, options = {}) {
  if (typeof value !== "string" || !value.trim()) {
    add(errors, path, "required_string", "A non-empty string is required.");
    return false;
  }
  if (options.max && value.length > options.max) {
    add(errors, path, "max_length", "The value exceeds the allowed length.");
    return false;
  }
  return true;
}
function checkRef(value, path, errors) {
  if (typeof value !== "string" || !OPAQUE_REF.test(value) || EMAIL.test(value)) {
    add(errors, path, "invalid_opaque_reference", "Use an opaque reference, not direct identifying data.");
    return false;
  }
  return true;
}
function findForbiddenKeys(value, path, errors) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => findForbiddenKeys(item, path + "[" + index + "]", errors));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_EVENT_KEYS.has(key.toLowerCase())) {
      add(errors, path + "." + key, "prohibited_personal_field", "Direct identifiers and raw learner text are not permitted in the general evidence event.");
    }
    findForbiddenKeys(child, path + "." + key, errors);
  }
}
function checkVersion(value, path, errors) {
  if (typeof value !== "string" || !SEMVER.test(value)) {
    add(errors, path, "invalid_version", "Use a semantic version such as 1.0.0.");
    return false;
  }
  return true;
}

export function validateDomainPack(pack) {
  const errors = [];
  if (!isRecord(pack)) {
    return { valid: false, errors: [{ path: "$", code: "object_required", message: "A domain-pack object is required." }] };
  }
  checkAllowedKeys(pack, "$", ["schemaVersion","packId","packVersion","title","description","lifecycle","domain","frameworks","competencies","contentRights","instructionalPolicy","safety","evaluation","governance"], errors);
  if (pack.schemaVersion !== "1.0.0") add(errors, "$.schemaVersion", "unsupported_schema", "Expected domain-pack schema version 1.0.0.");
  if (typeof pack.packId !== "string" || !SLUG.test(pack.packId)) add(errors, "$.packId", "invalid_pack_id", "packId must be a stable lowercase slug.");
  checkVersion(pack.packVersion, "$.packVersion", errors);
  requireString(pack.title, "$.title", errors, { max: 120 });
  requireString(pack.description, "$.description", errors, { max: 1200 });
  if (!DOMAIN_LIFECYCLES.has(pack.lifecycle)) add(errors, "$.lifecycle", "invalid_lifecycle", "Lifecycle must be draft, review, pilot, production or retired.");

  const domain = pack.domain;
  if (!isRecord(domain)) {
    add(errors, "$.domain", "object_required", "A domain descriptor is required.");
  } else {
    checkAllowedKeys(domain, "$.domain", ["subjectArea","contexts","languages"], errors);
    if (!SUBJECT_AREAS.has(domain.subjectArea)) add(errors, "$.domain.subjectArea", "invalid_subject", "The subject area is not in the platform subject registry.");
    if (!Array.isArray(domain.contexts) || domain.contexts.length === 0 || domain.contexts.some(x => !CONTEXTS.has(x))) {
      add(errors, "$.domain.contexts", "invalid_contexts", "Provide one or more supported learning contexts.");
    }
    if (!Array.isArray(domain.languages) || domain.languages.length === 0 || domain.languages.some(x => typeof x !== "string" || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(x))) {
      add(errors, "$.domain.languages", "invalid_languages", "Provide language tags such as en or en-US.");
    }
  }

  const frameworks = Array.isArray(pack.frameworks) ? pack.frameworks : [];
  if (!Array.isArray(pack.frameworks)) add(errors, "$.frameworks", "array_required", "frameworks must be an array.");
  const frameworkKeys = new Set();
  for (const [i, framework] of frameworks.entries()) {
    const path = "$.frameworks[" + i + "]";
    if (!isRecord(framework)) { add(errors, path, "object_required", "A framework descriptor is required."); continue; }
    checkAllowedKeys(framework, path, ["frameworkId","title","version","authority","sourceUrl","licenseStatement"], errors);
    requireString(framework.frameworkId, path + ".frameworkId", errors, { max: 120 });
    requireString(framework.title, path + ".title", errors, { max: 160 });
    checkVersion(framework.version, path + ".version", errors);
    if (!["official", "institutional", "internal"].includes(framework.authority)) add(errors, path + ".authority", "invalid_authority", "authority must be official, institutional or internal.");
    requireString(framework.licenseStatement, path + ".licenseStatement", errors, { max: 500 });
    const key = framework.frameworkId + "@" + framework.version;
    if (frameworkKeys.has(key)) add(errors, path, "duplicate_framework", "Framework IDs and versions must be unique within a pack.");
    frameworkKeys.add(key);
    if (framework.authority !== "internal" && (!framework.sourceUrl || !String(framework.sourceUrl).startsWith("https://"))) {
      add(errors, path + ".sourceUrl", "source_url_required", "Official and institutional frameworks require a source URL.");
    }
    if (framework.sourceUrl != null) {
      try {
        const url = new URL(framework.sourceUrl);
        if (url.protocol !== "https:") add(errors, path + ".sourceUrl", "https_required", "Framework source URLs must use HTTPS.");
      } catch { add(errors, path + ".sourceUrl", "invalid_url", "sourceUrl must be an absolute HTTPS URL."); }
    }
  }

  const competencies = Array.isArray(pack.competencies) ? pack.competencies : [];
  if (!Array.isArray(pack.competencies) || competencies.length === 0) add(errors, "$.competencies", "competencies_required", "A domain pack must define at least one competency.");
  const competencyIds = new Set();
  for (const [i, competency] of competencies.entries()) {
    const path = "$.competencies[" + i + "]";
    if (!isRecord(competency)) { add(errors, path, "object_required", "A competency object is required."); continue; }
    checkAllowedKeys(competency, path, ["competencyId","title","objective","prerequisiteIds","frameworkMappings","assessmentMethods","instructionalStrategies"], errors);
    if (typeof competency.competencyId !== "string" || !SLUG.test(competency.competencyId)) add(errors, path + ".competencyId", "invalid_competency_id", "Use a stable lowercase competency slug.");
    else if (competencyIds.has(competency.competencyId)) add(errors, path + ".competencyId", "duplicate_competency", "Competency IDs must be unique within the pack.");
    else competencyIds.add(competency.competencyId);
    requireString(competency.title, path + ".title", errors, { max: 160 });
    requireString(competency.objective, path + ".objective", errors, { max: 500 });
    if (!Array.isArray(competency.prerequisiteIds)) add(errors, path + ".prerequisiteIds", "array_required", "prerequisiteIds must be an array.");
    if (!Array.isArray(competency.assessmentMethods) || competency.assessmentMethods.length === 0) add(errors, path + ".assessmentMethods", "assessment_method_required", "Each competency must declare at least one assessment method.");
    if (!Array.isArray(competency.instructionalStrategies) || competency.instructionalStrategies.length === 0) add(errors, path + ".instructionalStrategies", "strategy_required", "Each competency must declare at least one instructional strategy.");
    if (competency.frameworkMappings != null && !Array.isArray(competency.frameworkMappings)) add(errors, path + ".frameworkMappings", "array_required", "frameworkMappings must be an array.");
    const mappings = Array.isArray(competency.frameworkMappings) ? competency.frameworkMappings : [];
    for (const [j, mapping] of mappings.entries()) {
      const mp = path + ".frameworkMappings[" + j + "]";
      if (!isRecord(mapping)) { add(errors, mp, "object_required", "A framework mapping is required."); continue; }
      checkAllowedKeys(mapping, mp, ["frameworkId","frameworkVersion","competencyId","mappingConfidence"], errors);
      if (!frameworkKeys.has(mapping.frameworkId + "@" + mapping.frameworkVersion)) add(errors, mp, "unknown_framework", "Every mapping must reference a framework declared by this pack.");
      requireString(mapping.competencyId, mp + ".competencyId", errors, { max: 160 });
      if (!["high", "medium", "low", "unreviewed"].includes(mapping.mappingConfidence)) add(errors, mp + ".mappingConfidence", "invalid_mapping_confidence", "Mapping confidence must be explicit.");
    }
  }
  const byId = new Map(competencies.filter(x => isRecord(x) && typeof x.competencyId === "string").map(x => [x.competencyId, x]));
  for (const [i, competency] of competencies.entries()) {
    if (!isRecord(competency) || !Array.isArray(competency.prerequisiteIds)) continue;
    for (const [j, prereq] of competency.prerequisiteIds.entries()) {
      if (!byId.has(prereq)) add(errors, "$.competencies[" + i + "].prerequisiteIds[" + j + "]", "unknown_prerequisite", "Every prerequisite must reference a competency in this pack.");
      if (prereq === competency.competencyId) add(errors, "$.competencies[" + i + "].prerequisiteIds[" + j + "]", "self_prerequisite", "A competency cannot be its own prerequisite.");
    }
  }
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    const item = byId.get(id);
    for (const prereq of item?.prerequisiteIds || []) {
      if (byId.has(prereq) && !visit(prereq)) return false;
    }
    visiting.delete(id); visited.add(id); return true;
  }
  for (const id of byId.keys()) {
    if (!visit(id)) {
      add(errors, "$.competencies", "prerequisite_cycle", "The prerequisite graph must be acyclic.");
      break;
    }
  }

  const rights = pack.contentRights;
  if (!isRecord(rights) || !["pending_review", "cleared", "restricted", "no_content"].includes(rights.status)) {
    add(errors, "$.contentRights", "invalid_content_rights", "A content-rights status is required.");
  } else {
    checkAllowedKeys(rights, "$.contentRights", ["status","sources"], errors);
    if (!Array.isArray(rights.sources)) {
    add(errors, "$.contentRights.sources", "array_required", "contentRights.sources must be an array.");
    }
  }
  const rightsSources = Array.isArray(rights?.sources) ? rights.sources : [];
  for (const [i, source] of rightsSources.entries()) {
    const path = "$.contentRights.sources[" + i + "]";
    if (!isRecord(source)) { add(errors, path, "object_required", "A content-rights source is required."); continue; }
    checkAllowedKeys(source, path, ["sourceRef","rightsType","reviewedAt"], errors);
    requireString(source.sourceRef, path + ".sourceRef", errors, { max: 200 });
    if (!["original", "public_domain", "open_license", "licensed", "permission_granted", "pending_review", "not_applicable"].includes(source.rightsType)) add(errors, path + ".rightsType", "invalid_rights_type", "An explicit rights type is required.");
    if (source.rightsType !== "pending_review" && source.reviewedAt && !isDateTime(source.reviewedAt)) add(errors, path + ".reviewedAt", "invalid_datetime", "reviewedAt must be an ISO date-time.");
    if (rights.status === "cleared" && source.rightsType !== "pending_review" && !isDateTime(source.reviewedAt)) add(errors, path + ".reviewedAt", "rights_review_timestamp_required", "Cleared rights sources require a review timestamp.");
  }

  const policy = pack.instructionalPolicy;
  if (!isRecord(policy)) add(errors, "$.instructionalPolicy", "object_required", "A versioned instructional policy is required.");
  else {
    checkAllowedKeys(policy, "$.instructionalPolicy", ["policyId","version","allowedStrategies","answerPolicy"], errors);
    requireString(policy.policyId, "$.instructionalPolicy.policyId", errors, { max: 120 });
    checkVersion(policy.version, "$.instructionalPolicy.version", errors);
    if (!Array.isArray(policy.allowedStrategies) || policy.allowedStrategies.length === 0) add(errors, "$.instructionalPolicy.allowedStrategies", "strategy_required", "At least one allowed strategy is required.");
    if (!["adaptive", "direct_answer_allowed", "attempt_first"].includes(policy.answerPolicy)) add(errors, "$.instructionalPolicy.answerPolicy", "invalid_answer_policy", "Declare the answer policy explicitly.");
  }

  const safety = pack.safety;
  if (!isRecord(safety)) add(errors, "$.safety", "object_required", "A domain safety profile is required.");
  else {
    checkAllowedKeys(safety, "$.safety", ["reviewStatus","externalResourcePolicy","ageAppropriate","prohibitedCapabilities"], errors);
    if (!["not_reviewed", "in_review", "approved", "rejected"].includes(safety.reviewStatus)) add(errors, "$.safety.reviewStatus", "invalid_safety_status", "A safety review state is required.");
    if (!["approved_only", "no_external", "restricted"].includes(safety.externalResourcePolicy)) add(errors, "$.safety.externalResourcePolicy", "invalid_external_policy", "External-resource policy must be explicit.");
    if (typeof safety.ageAppropriate !== "boolean") add(errors, "$.safety.ageAppropriate", "boolean_required", "ageAppropriate must be an explicit review result.");
    if (!Array.isArray(safety.prohibitedCapabilities)) add(errors, "$.safety.prohibitedCapabilities", "array_required", "prohibitedCapabilities must be an array.");
  }

  const evaluation = pack.evaluation;
  if (!isRecord(evaluation)) add(errors, "$.evaluation", "object_required", "A versioned evaluation record is required.");
  else {
    checkAllowedKeys(evaluation, "$.evaluation", ["status","testSuiteId","testSuiteVersion","caseCount","lastRunAt"], errors);
    if (!["not_run", "passed", "failed"].includes(evaluation.status)) add(errors, "$.evaluation.status", "invalid_evaluation_status", "Evaluation status must be explicit.");
    requireString(evaluation.testSuiteId, "$.evaluation.testSuiteId", errors, { max: 120 });
    checkVersion(evaluation.testSuiteVersion, "$.evaluation.testSuiteVersion", errors);
    if (!Number.isInteger(evaluation.caseCount) || evaluation.caseCount < 0) add(errors, "$.evaluation.caseCount", "invalid_case_count", "caseCount must be a non-negative integer.");
    if (evaluation.status === "passed" && (!isDateTime(evaluation.lastRunAt) || evaluation.caseCount < 1)) add(errors, "$.evaluation", "incomplete_pass_record", "A passed evaluation requires a timestamp and at least one test case.");
  }

  const governance = pack.governance;
  if (!isRecord(governance) || !Array.isArray(governance.approvals)) add(errors, "$.governance.approvals", "approvals_required", "A governance approval list is required.");
  else checkAllowedKeys(governance, "$.governance", ["approvals"], errors);
  const approvals = Array.isArray(governance?.approvals) ? governance.approvals : [];
  for (const [i, approval] of approvals.entries()) {
    const path = "$.governance.approvals[" + i + "]";
    if (!isRecord(approval)) { add(errors, path, "object_required", "An approval record is required."); continue; }
    checkAllowedKeys(approval, path, ["role","approvalRef","approvedAt"], errors);
    if (!APPROVAL_ROLES.has(approval.role)) add(errors, path + ".role", "invalid_approval_role", "Approval role is not recognized.");
    requireString(approval.approvalRef, path + ".approvalRef", errors, { max: 160 });
    if (!isDateTime(approval.approvedAt)) add(errors, path + ".approvedAt", "invalid_datetime", "Approvals require a timestamp.");
  }

  if (["pilot", "production"].includes(pack.lifecycle)) {
    if (rights?.status !== "cleared" || rightsSources.length === 0 || rightsSources.some(s => !s || s.rightsType === "pending_review" || !isDateTime(s.reviewedAt))) add(errors, "$.contentRights", "release_rights_gate", "Pilot/production packs require reviewed content rights and timestamps.");
    if (safety?.reviewStatus !== "approved" || safety?.ageAppropriate !== true) add(errors, "$.safety", "release_safety_gate", "Pilot/production packs require an approved, age-appropriate safety review.");
    if (evaluation?.status !== "passed" || !(evaluation?.caseCount > 0)) add(errors, "$.evaluation", "release_evaluation_gate", "Pilot/production packs require a passing, non-empty evaluation suite.");
    const roles = new Set(approvals.map(x => x?.role));
    for (const role of ["domain_expert", "learning_science", "content_rights", "safety_privacy"]) {
      if (!roles.has(role)) add(errors, "$.governance.approvals", "missing_release_approval", "Missing required release approval: " + role + ".");
    }
  }
  if (pack.lifecycle === "production") {
    const roles = new Set(approvals.map(x => x?.role));
    for (const role of ["platform_architecture", "ai_quality"]) {
      if (!roles.has(role)) add(errors, "$.governance.approvals", "missing_production_approval", "Missing production approval: " + role + ".");
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateLearningEvidenceEvent(event) {
  const errors = [];
  if (!isRecord(event)) return { valid: false, errors: [{ path: "$", code: "object_required", message: "An evidence-event object is required." }] };
  checkAllowedKeys(event, "$", ["schemaVersion","eventId","eventType","learnerRef","tenantRef","occurredAt","sessionRef","domainPackRef","competencyRefs","activityRef","observation","assessment","inference","attestation","provenance","purposeScope"], errors);
  findForbiddenKeys(event, "$", errors);
  const isEvidenceV1 = event.schemaVersion === "1.0.0";
  const isEvidenceV11 = event.schemaVersion === "1.1.0";
  if (!isEvidenceV1 && !isEvidenceV11) add(errors, "$.schemaVersion", "unsupported_schema", "Expected evidence-event schema version 1.0.0 or 1.1.0.");
  if (!UUID.test(event.eventId || "")) add(errors, "$.eventId", "invalid_event_id", "eventId must be a UUID.");
  if (!EVENT_TYPES.has(event.eventType)) add(errors, "$.eventType", "invalid_event_type", "eventType must be observation, assessment, inference or attestation.");
  checkRef(event.learnerRef, "$.learnerRef", errors);
  if (event.tenantRef != null) checkRef(event.tenantRef, "$.tenantRef", errors);
  if (!isDateTime(event.occurredAt)) add(errors, "$.occurredAt", "invalid_datetime", "occurredAt must be an ISO date-time.");
  if (event.sessionRef != null) checkRef(event.sessionRef, "$.sessionRef", errors);

  if (event.activityRef != null) {
    if (!isRecord(event.activityRef)) add(errors, "$.activityRef", "object_required", "activityRef must be an object.");
    else {
      checkAllowedKeys(event.activityRef, "$.activityRef", ["activityId","activityVersion"], errors);
      requireString(event.activityRef.activityId, "$.activityRef.activityId", errors, { max: 160 });
      checkVersion(event.activityRef.activityVersion, "$.activityRef.activityVersion", errors);
    }
  }

  const packRef = event.domainPackRef;
  if (!isRecord(packRef) || !SLUG.test(packRef.packId || "")) add(errors, "$.domainPackRef", "invalid_domain_pack_ref", "A stable domain-pack ID is required.");
  else {
    checkAllowedKeys(packRef, "$.domainPackRef", ["packId","packVersion"], errors);
    checkVersion(packRef.packVersion, "$.domainPackRef.packVersion", errors);
  }

  if (!Array.isArray(event.competencyRefs) || event.competencyRefs.length === 0) add(errors, "$.competencyRefs", "competency_refs_required", "At least one competency reference is required.");
  const competencyRefs = Array.isArray(event.competencyRefs) ? event.competencyRefs : [];
  for (const [i, ref] of competencyRefs.entries()) {
    const path = "$.competencyRefs[" + i + "]";
    if (!isRecord(ref)) { add(errors, path, "object_required", "A competency reference is required."); continue; }
    checkAllowedKeys(ref, path, ["framework","frameworkVersion","competencyId"], errors);
    requireString(ref.framework, path + ".framework", errors, { max: 120 });
    requireString(ref.competencyId, path + ".competencyId", errors, { max: 160 });
    checkVersion(ref.frameworkVersion, path + ".frameworkVersion", errors);
  }

  const purpose = event.purposeScope;
  if (!isRecord(purpose)) add(errors, "$.purposeScope", "purpose_scope_required", "A purpose/authority decision reference is required.");
  else {
    checkAllowedKeys(
      purpose,
      "$.purposeScope",
      isEvidenceV11
        ? ["purposeId","decisionRef","policyVersion","policyRef","authorityRef"]
        : ["purposeId","decisionRef","policyVersion","authorityRef"],
      errors,
    );
    requireString(purpose.purposeId, "$.purposeScope.purposeId", errors, { max: 120 });
    checkRef(purpose.decisionRef, "$.purposeScope.decisionRef", errors);
    checkVersion(purpose.policyVersion, "$.purposeScope.policyVersion", errors);
    if (isEvidenceV11) checkRef(purpose.policyRef, "$.purposeScope.policyRef", errors);
    if (purpose.authorityRef != null) checkRef(purpose.authorityRef, "$.purposeScope.authorityRef", errors);
  }

  const provenance = event.provenance;
  if (!isRecord(provenance)) add(errors, "$.provenance", "provenance_required", "Versioned provenance is required.");
  else {
    checkAllowedKeys(
      provenance,
      "$.provenance",
      isEvidenceV11
        ? ["source","policyVersion","policyRef","domainPackVersion","correlationRef"]
        : ["source","policyVersion","domainPackVersion","correlationRef"],
      errors,
    );
    if (!SOURCES.has(provenance.source)) add(errors, "$.provenance.source", "invalid_source", "Evidence source is not recognized.");
    requireString(provenance.policyVersion, "$.provenance.policyVersion", errors, { max: 80 });
    if (isEvidenceV11) checkRef(provenance.policyRef, "$.provenance.policyRef", errors);
    checkVersion(provenance.domainPackVersion, "$.provenance.domainPackVersion", errors);
    if (provenance.correlationRef != null) checkRef(provenance.correlationRef, "$.provenance.correlationRef", errors);
  }
  if (packRef && provenance?.domainPackVersion && packRef.packVersion !== provenance.domainPackVersion) {
    add(errors, "$.provenance.domainPackVersion", "domain_version_mismatch", "Provenance and domainPackRef versions must match.");
  }

  const observation = event.observation;
  if (["observation", "assessment"].includes(event.eventType)) {
    if (!isRecord(observation)) add(errors, "$.observation", "observation_required", "Observation and its source context are required.");
    else {
      checkAllowedKeys(observation, "$.observation", ["responseRef","outcome","supportLevel","independence","independenceBasis"], errors);
      if (!OUTCOMES.has(observation.outcome)) add(errors, "$.observation.outcome", "invalid_outcome", "Observation outcome is not recognized.");
      if (!SUPPORT_LEVELS.has(observation.supportLevel)) add(errors, "$.observation.supportLevel", "invalid_support_level", "Support level must be explicit.");
      if (!INDEPENDENCE.has(observation.independence)) add(errors, "$.observation.independence", "invalid_independence", "Independence must be explicit.");
      if (!INDEPENDENCE_BASES.has(observation.independenceBasis)) add(errors, "$.observation.independenceBasis", "invalid_independence_basis", "Independence provenance must be explicit.");
      if (observation.independence === "independent" && (observation.independenceBasis === "unknown" || observation.supportLevel !== "none")) {
        add(errors, "$.observation", "unproven_independence", "Independent evidence requires a trusted independence basis and no recorded support.");
      }
      if (observation.supportLevel !== "none" && observation.independence === "independent") {
        add(errors, "$.observation", "support_conflicts_with_independence", "Supported work cannot be marked independent.");
      }
      if (observation.responseRef != null) checkRef(observation.responseRef, "$.observation.responseRef", errors);
    }
  } else if (observation != null) {
    add(errors, "$.observation", "unexpected_observation", "Only observation and assessment events carry an observation object.");
  }

  if (event.eventType === "assessment") {
    const assessment = event.assessment;
    if (!isRecord(assessment)) add(errors, "$.assessment", "assessment_required", "Assessment events require an assessment method.");
    else {
      checkAllowedKeys(assessment, "$.assessment", ["methodId","methodVersion","assessorType","reviewStatus"], errors);
      requireString(assessment.methodId, "$.assessment.methodId", errors, { max: 120 });
      checkVersion(assessment.methodVersion, "$.assessment.methodVersion", errors);
      if (!["automated_rule", "tutor_assisted", "teacher", "external_assessor"].includes(assessment.assessorType)) add(errors, "$.assessment.assessorType", "invalid_assessor_type", "assessorType is not recognized.");
      if (!REVIEW_STATUS.has(assessment.reviewStatus)) add(errors, "$.assessment.reviewStatus", "invalid_review_status", "reviewStatus is not recognized.");
    }
  } else if (event.assessment != null) add(errors, "$.assessment", "unexpected_assessment", "Only assessment events carry an assessment object.");

  if (event.eventType === "inference") {
    const inference = event.inference;
    if (!isRecord(inference)) add(errors, "$.inference", "inference_required", "Inference events require an algorithm and source evidence.");
    else {
      checkAllowedKeys(inference, "$.inference", ["algorithmId","algorithmVersion","estimatedState","confidence","evidenceEventRefs"], errors);
      requireString(inference.algorithmId, "$.inference.algorithmId", errors, { max: 120 });
      checkVersion(inference.algorithmVersion, "$.inference.algorithmVersion", errors);
      if (!["unassessed", "emerging", "developing", "secure", "unknown"].includes(inference.estimatedState)) add(errors, "$.inference.estimatedState", "invalid_estimated_state", "Estimated state must use a declared status.");
      if (!["low", "medium", "high", "not_calibrated"].includes(inference.confidence)) add(errors, "$.inference.confidence", "invalid_confidence", "Confidence must be explicit.");
      if (!Array.isArray(inference.evidenceEventRefs) || inference.evidenceEventRefs.length === 0) add(errors, "$.inference.evidenceEventRefs", "evidence_refs_required", "Inferences must cite one or more evidence events.");
      const evidenceEventRefs = Array.isArray(inference.evidenceEventRefs) ? inference.evidenceEventRefs : [];
      for (const [i, ref] of evidenceEventRefs.entries()) checkRef(ref, "$.inference.evidenceEventRefs[" + i + "]", errors);
    }
  } else if (event.inference != null) add(errors, "$.inference", "unexpected_inference", "Only inference events carry an inference object.");

  if (event.eventType === "attestation") {
    const attestation = event.attestation;
    if (!isRecord(attestation)) add(errors, "$.attestation", "attestation_required", "Attestation events require issuer and criteria references.");
    else {
      checkAllowedKeys(attestation, "$.attestation", ["issuerRef","credentialRef","criteriaRef","status"], errors);
      checkRef(attestation.issuerRef, "$.attestation.issuerRef", errors);
      requireString(attestation.criteriaRef, "$.attestation.criteriaRef", errors, { max: 160 });
      if (!["issued", "revoked", "pending_verification"].includes(attestation.status)) add(errors, "$.attestation.status", "invalid_attestation_status", "Attestation status is not recognized.");
      if (attestation.credentialRef != null) checkRef(attestation.credentialRef, "$.attestation.credentialRef", errors);
    }
  } else if (event.attestation != null) add(errors, "$.attestation", "unexpected_attestation", "Only attestation events carry an attestation object.");

  return { valid: errors.length === 0, errors };
}

export const LEARNING_DOMAIN_SCHEMA_VERSION = "1.0.0";
export const LEARNING_EVIDENCE_SCHEMA_VERSION = "1.1.0";
