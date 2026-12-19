export const LEARNING_SCHEMA_VERSION = 1;
export const REVIEW_INTERVALS_HOURS = {
  incorrect: 4,
  partial: 18,
  independentCorrect: [24, 72, 168, 336],
};
export const LEARNING_PROJECTION_PAGE_SIZE = 500;
export const MAX_PROJECTION_EVENTS = 5000;
const LEARNING_EVENT_COLUMNS = "id,thread_id,path_id,subject_area,concept_key,concept,event_type,outcome,independence,independence_basis,support_level,assessment_key,context_key,source,schema_version,evidence_note,occurred_at,created_at";
export const ALLOWED_SUBJECTS = new Set([
  "mathematics","physics","chemistry","biology","earth-science","computer-science",
  "robotics-engineering","languages","history-civics","social-sciences","literature",
  "arts-design","economics-business","health-education","law-finance","vocational",
  "reading-literacy","interdisciplinary","unspecified",
]);
export const ALLOWED_EVENT_TYPES = new Set([
  "check_assessed","diagnostic_item_assessed","review_attempt_assessed",
  "transfer_check_assessed","learner_output_assessed",
]);
const ALLOWED_OUTCOMES = new Set(["correct","partial","incorrect"]);
const ALLOWED_INDEPENDENCE = new Set(["independent","supported","unknown"]);
const ALLOWED_SUPPORT = new Set(["none","cue","hint","scaffold","worked_example","full_solution","unknown"]);
const ALLOWED_SOURCES = new Set(["tutor_check","diagnostic","review","transfer","learner_output"]);
const isServerVerifiedIndependent = event => event?.independence === "independent"
  && event?.support_level === "none"
  && event?.independence_basis === "server_assessment_lifecycle";
export const safeText = (value, max = 160) => typeof value === "string"
  ? value.replace(/\u0000/g, "").replace(/\s+/g, " ").trim().slice(0, max)
  : "";

const TRUSTED_RECORD_ACCOUNT_TYPES = new Set(["learner_minimum_age", "adult_role_minimum_age"]);
export const LEARNING_RECORD_CONSENT_POLICY_VERSION = "r42-learning-record-v1";
export const LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION = "r42-eligibility-v1";
export const LEARNING_RECORD_PURPOSE = "longitudinal_learning_evidence";
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const isServerTimestamp = value => typeof value === "string"
  && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const isDatabaseTimestamp = value => typeof value === "string" && Number.isFinite(Date.parse(value));

/**
 * Only a server-verified eligibility decision may pass this check. Consent is
 * intentionally not inferred from Auth metadata; it is read from the
 * append-only consent-event ledger by getLatestLearningRecordConsent().
 */
export function hasTrustedLearningRecordEligibility(user) {
  const appMetadata = user?.app_metadata && typeof user.app_metadata === "object"
    ? user.app_metadata : {};
  const userMetadata = user?.user_metadata && typeof user.user_metadata === "object"
    ? user.user_metadata : {};
  const trustedAccountType = safeText(appMetadata.account_type, 64).toLowerCase();
  const userAccountType = safeText(userMetadata.account_type, 64).toLowerCase();
  const userAgeBand = safeText(userMetadata.age_band, 64).toLowerCase();
  const supervisedChildSignal = trustedAccountType === "parent_managed_child"
    || userAccountType === "parent_managed_child"
    || userAgeBand === "parent_managed";
  const eligibilityReference = safeText(appMetadata.learning_record_eligibility_reference, 64);
  return !!safeText(user?.id, 64)
    && TRUSTED_RECORD_ACCOUNT_TYPES.has(trustedAccountType)
    && appMetadata.learning_record_eligibility_verified === true
    && appMetadata.learning_record_eligibility_policy_version === LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION
    && isServerTimestamp(appMetadata.learning_record_eligibility_verified_at)
    && UUID_PATTERN.test(eligibilityReference)
    && !supervisedChildSignal;
}

/**
 * A grant is valid only when the newest server-stored event is a self-grant
 * for this exact user, purpose, notice version and verified eligibility
 * reference. A newer withdrawal automatically disables the feature.
 */
export function hasTrustedLearningRecordConsent(user, consentEvent) {
  if (!hasTrustedLearningRecordEligibility(user) || !consentEvent) return false;
  const userId = safeText(user?.id, 64).toLowerCase();
  const eligibilityReference = safeText(user?.app_metadata?.learning_record_eligibility_reference, 64).toLowerCase();
  return user?.app_metadata?.learning_record_consent_blocked !== true
    && UUID_PATTERN.test(safeText(consentEvent.id, 64))
    && safeText(consentEvent.user_id, 64).toLowerCase() === userId
    && safeText(consentEvent.actor_user_id, 64).toLowerCase() === userId
    && consentEvent.actor_type === "self"
    && consentEvent.decision === "granted"
    && consentEvent.purpose === LEARNING_RECORD_PURPOSE
    && consentEvent.consent_policy_version === LEARNING_RECORD_CONSENT_POLICY_VERSION
    && SHA256_PATTERN.test(safeText(consentEvent.notice_sha256, 64))
    && consentEvent.eligibility_policy_version === LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION
    && safeText(consentEvent.eligibility_reference_id, 64).toLowerCase() === eligibilityReference
    && consentEvent.schema_version === 1
    && isDatabaseTimestamp(consentEvent.created_at);
}

export async function getLatestLearningRecordConsent(db, user) {
  if (!user?.id) return { enabled: false, event: null, error: { code: "USER_REQUIRED" } };
  const { data, error } = await db.from("learning_record_consent_events")
    .select("id,event_sequence,user_id,actor_user_id,actor_type,decision,purpose,consent_policy_version,notice_sha256,eligibility_policy_version,eligibility_reference_id,schema_version,created_at")
    .eq("user_id", user.id)
    .order("event_sequence", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { enabled: false, event: null, error };
  return {
    enabled: hasTrustedLearningRecordConsent(user, data),
    event: data || null,
    error: null,
  };
}
export const normalizeConceptKey = (subject, concept) => {
  const s = safeText(subject, 40).toLowerCase();
  const c = safeText(concept, 160).normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, "-").slice(0, 120);
  return ALLOWED_SUBJECTS.has(s) && c ? s + ":" + c : "";
};
export async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
const EXPLICIT_TUTOR_SUPPORT_REQUEST = /\b(?:hint|clue|nudge|worked examples?|full (?:answer|solution)|show (?:me )?(?:the )?(?:answer|solution)|tell me (?:the )?(?:answer|solution)|reveal (?:the )?(?:answer|solution)|walk me through|guide me through|help me solve|help me understand|explain (?:that|it|again|how|why)|another example|more examples|i(?:'m| am) stuck|i do not understand|i don't understand)\b/i;

export function isExplicitTutorSupportRequest(prompt) {
  return typeof prompt === "string" && EXPLICIT_TUTOR_SUPPORT_REQUEST.test(prompt);
}

/** A first check issued as part of an explicit support response is supported. */
export function shouldStartTutorAssessmentSupported(explicitSupportRequest, priorAssessment) {
  return explicitSupportRequest === true && !priorAssessment;
}

export async function hmacSha256(secret, value) {
  if (typeof secret !== "string" || !secret) throw new Error("A server-side fingerprint key is required.");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
export async function buildTutorEvidenceEvent({ userId, threadId, prompt, priorQuestion, learningState }) {
  const concept = safeText(learningState?.assessedConcept, 160);
  const subject = safeText(learningState?.subjectArea, 40).toLowerCase();
  const outcome = safeText(learningState?.lastCheck, 16).toLowerCase();
  const question = safeText(priorQuestion, 1800);
  const thread = safeText(threadId, 128);
  const conceptKey = normalizeConceptKey(subject, concept);
  if (!userId || !thread || !concept || !conceptKey || !question || !ALLOWED_SUBJECTS.has(subject) || !ALLOWED_OUTCOMES.has(outcome)) return null;
  const questionFingerprint = await sha256(question.toLowerCase().replace(/\s+/g, " "));
  const assessmentKey = await sha256(subject + "|" + concept.toLowerCase() + "|" + questionFingerprint);
  const contextKey = questionFingerprint;
  const attemptKey = await sha256(String(userId) + "|" + thread + "|" + assessmentKey + "|" + outcome + "|" + safeText(prompt, 1800).toLowerCase());
  return {
    user_id: userId,
    thread_id: thread,
    path_id: safeText(learningState?.learningPath?.pathId, 128) || null,
    subject_area: subject,
    concept_key: conceptKey,
    concept,
    event_type: "check_assessed",
    outcome,
    independence: "unknown",
    independence_basis: "unknown",
    support_level: "unknown",
    assessment_key: assessmentKey,
    context_key: contextKey,
    attempt_key: attemptKey,
    source: "tutor_check",
    schema_version: LEARNING_SCHEMA_VERSION,
  };
}

export function extractFinalTutorQuestion(reply) {
  if (typeof reply !== "string" || !reply.trim()) return "";
  const normalizeLine = line => line
    .replace(/^\s*(?:[-*+>]\s*)+/, "")
    .replace(/[*_~]+$/g, "")
    .trim();
  const lines = reply
    .split(/\r?\n/)
    .map(normalizeLine)
    .filter(Boolean);
  if (!lines.length) return "";
  const candidate = lines[lines.length - 1];
  // Keep the issuance boundary strict: an earlier standalone question or
  // more than one question mark in the final line is ambiguous. A quoted
  // question mark in explanatory prose (for example, the literal "why?")
  // does not by itself invalidate one clearly-delimited final check.
  if (lines.slice(0, -1).some(line => /\?(?=\s|$)/.test(line))) return "";
  if (candidate.length < 8 || candidate.length > 400 || !candidate.endsWith("?")) return "";
  if ((candidate.match(/\?/g) || []).length !== 1) return "";
  return safeText(candidate, 400);
}


/**
 * Verify a single numeric answer to a simple whole-number addition check.
 * Deliberately narrow: unsupported wording or ambiguous questions return null
 * so the Agent can retain its existing tutor assessment path.
 */
export function verifySimpleIntegerAdditionAssessment(questionReply, answerText, candidateTutorReply = "") {
  const question = extractFinalTutorQuestion(questionReply);
  if (!question) return null;
  const normalizedQuestion = question.replace(/^\*+|\*+$/g, "").trim();
  // The model may put a brief transition before its final check on the same
  // line (for example, "Correct. 15 + 9 = 24. Next: what is 6 + 11?").
  // Match only the final, single arithmetic question; keep the outer
  // question fingerprint extraction unchanged so issued-session provenance
  // remains byte-for-byte compatible with existing pending assessments.
  const questionMatch = normalizedQuestion.match(
    /(?:^|[\s:;.!—–-])(?:(?:what\s+is|what[’']s|how\s+much\s+is|calculate|compute|add|work\s+out|find|solve)\s+)?(\d{1,7}(?:\s*(?:\+|＋|plus)\s*\d{1,7})+)\s*\?$/i,
  );
  if (!questionMatch) return null;

  // Parse the complete expression, not just the final two operands.
  // This prevents a multi-addend check from silently dropping its first term.
  const operands = [...questionMatch[1].matchAll(/\d{1,7}/g)].map(match => Number(match[0]));
  if (operands.length < 2 || !operands.every(Number.isSafeInteger)) return null;
  const expected = operands.reduce((sum, operand) => sum + operand, 0);
  if (!Number.isSafeInteger(expected)) return null;
  const left = operands[0];
  const right = operands[operands.length - 1];

  const normalizedAnswer = safeText(answerText, 160);
  const answerMatch = normalizedAnswer.match(
    /^(?:(?:(?:the\s+)?answer\s*(?:is|:)\s*)|(?:it(?:'s|\s+is)\s+)|(?:equals?\s+))?(\d{1,10})[.!]?$/i,
  );
  if (!answerMatch) return null;
  const submitted = Number(answerMatch[1]);
  if (!Number.isSafeInteger(submitted)) return null;

  const outcome = submitted === expected ? "correct" : "incorrect";
  const nextQuestion = extractFinalTutorQuestion(candidateTutorReply);
  const feedback = (outcome === "correct" ? "Correct." : "Not quite.")
    + " " + operands.join(" + ") + " = " + expected + "."
    + (nextQuestion ? "\n\n" + nextQuestion : "");

  return { left, right, operands, expected, submitted, outcome, nextQuestion, feedback };
}

export function tutorAssessmentSessionBlockReason({
  userId, threadId, consentEventId, learningState, reply, fingerprintKey,
}) {
  const subject = safeText(learningState?.subjectArea, 40).toLowerCase();
  const concept = safeText(learningState?.currentConcept, 160);
  if (!UUID_PATTERN.test(safeText(userId, 64))) return "invalid_user_id";
  if (!safeText(threadId, 128)) return "missing_thread_id";
  if (!UUID_PATTERN.test(safeText(consentEventId, 64))) return "invalid_consent_event";
  if (!safeText(fingerprintKey, 4096)) return "missing_fingerprint_key";
  if (!ALLOWED_SUBJECTS.has(subject)) return "unsupported_subject_area";
  if (!concept) return "missing_current_concept";
  if (!normalizeConceptKey(subject, concept)) return "invalid_concept_key";
  if (!extractFinalTutorQuestion(reply)) return "final_question_not_unambiguous";
  return null;
}

/**
 * Build a server-owned pending assessment from the actual tutor response.
 * Only a short question fingerprint is retained; question and learner text
 * are never written to the lifecycle table.
 */
export async function buildTutorAssessmentSession({
  userId, threadId, consentEventId, learningState, reply, fingerprintKey,
}) {
  const blockReason = tutorAssessmentSessionBlockReason({
    userId, threadId, consentEventId, learningState, reply, fingerprintKey,
  });
  if (blockReason) return null;
  const subject = safeText(learningState?.subjectArea, 40).toLowerCase();
  const concept = safeText(learningState?.currentConcept, 160);
  const question = extractFinalTutorQuestion(reply);
  const conceptKey = normalizeConceptKey(subject, concept);

  const assessmentId = crypto.randomUUID();
  const questionFingerprint = await hmacSha256(
    fingerprintKey,
    userId + "|" + assessmentId + "|" + question.toLowerCase().replace(/\s+/g, " "),
  );
  const assessmentKey = await sha256(subject + "|" + concept.toLowerCase() + "|" + questionFingerprint);
  const now = new Date().toISOString();
  return {
    user_id: userId,
    thread_id: safeText(threadId, 128),
    assessment_id: assessmentId,
    consent_event_id: consentEventId,
    subject_area: subject,
    concept_key: conceptKey,
    concept,
    path_id: safeText(learningState?.learningPath?.pathId, 128) || null,
    question_sha256: questionFingerprint,
    assessment_key: assessmentKey,
    context_key: questionFingerprint,
    support_seen: false,
    status: "active",
    issued_at: now,
    updated_at: now,
    answered_at: null,
  };
}

/** Match an AI-assessed result to the server-issued pending concept. */
export function tutorAssessmentResultMatches(assessment, learningState) {
  if (!assessment || assessment.status !== "active" || !learningState) return false;
  const outcome = safeText(learningState.lastCheck, 16).toLowerCase();
  if (!ALLOWED_OUTCOMES.has(outcome)) return false;
  return normalizeConceptKey(
    safeText(learningState.subjectArea, 40).toLowerCase(),
    safeText(learningState.assessedConcept, 160),
  ) === assessment.concept_key;
}

/** Confirm that the last assistant message still contains the server-issued check. */
export async function tutorAssessmentQuestionMatches(assessment, priorAssistantReply, fingerprintKey) {
  if (!assessment || typeof priorAssistantReply !== "string" || !safeText(fingerprintKey, 4096)) return false;
  const question = extractFinalTutorQuestion(priorAssistantReply);
  if (!question || !SHA256_PATTERN.test(safeText(assessment.question_sha256, 64))) return false;
  const fingerprint = await hmacSha256(
    fingerprintKey,
    assessment.user_id + "|" + assessment.assessment_id + "|" + question.toLowerCase().replace(/\s+/g, " "),
  );
  return fingerprint === assessment.question_sha256;
}

/** Carry support only when the exact same pending question is reissued. */
export async function shouldCarryTutorAssessmentSupport(
  assessment, nextTutorReply, fingerprintKey, priorAttemptWasSupported,
) {
  if (priorAttemptWasSupported !== true) return false;
  return await tutorAssessmentQuestionMatches(assessment, nextTutorReply, fingerprintKey);
}

/**
 * Create an evidence event only from a matching server-issued assessment.
 * The AI supplies the outcome; the server verifies the attempt sequence and
 * whether another tutor response intervened. Outcome correctness is not
 * independently certified by this function.
 */
export async function buildServerVerifiedTutorEvidenceEvent({
  userId, threadId, assessment, outcome,
}) {
  const cleanOutcome = safeText(outcome, 16).toLowerCase();
  if (!assessment
    || assessment.status !== "active"
    || assessment.user_id !== userId
    || assessment.thread_id !== threadId
    || !UUID_PATTERN.test(safeText(assessment.assessment_id, 64))
    || !UUID_PATTERN.test(safeText(assessment.consent_event_id, 64))
    || !ALLOWED_SUBJECTS.has(assessment.subject_area)
    || !ALLOWED_OUTCOMES.has(cleanOutcome)
    || !ALLOWED_INDEPENDENCE.has(assessment.support_seen === true ? "supported" : assessment.support_seen === false ? "independent" : "")
    || !SHA256_PATTERN.test(safeText(assessment.assessment_key, 64))
    || !SHA256_PATTERN.test(safeText(assessment.context_key, 64))
    || !SHA256_PATTERN.test(safeText(assessment.question_sha256, 64))
    || normalizeConceptKey(assessment.subject_area, assessment.concept) !== assessment.concept_key
    || !isDatabaseTimestamp(assessment.issued_at)) return null;

  const supported = assessment.support_seen === true;
  return {
    user_id: userId,
    thread_id: threadId,
    path_id: assessment.path_id || null,
    subject_area: assessment.subject_area,
    concept_key: assessment.concept_key,
    concept: assessment.concept,
    event_type: "check_assessed",
    outcome: cleanOutcome,
    independence: supported ? "supported" : "independent",
    independence_basis: supported ? "unknown" : "server_assessment_lifecycle",
    support_level: supported ? "unknown" : "none",
    assessment_key: assessment.assessment_key,
    context_key: assessment.context_key,
    attempt_key: await sha256("r42-tutor-assessment|" + userId + "|" + assessment.assessment_id),
    source: "tutor_check",
    schema_version: LEARNING_SCHEMA_VERSION,
  };
}

function eventTimestamp(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
}
function compareLearningEvents(a, b) {
  const occurred = eventTimestamp(a.occurred_at) - eventTimestamp(b.occurred_at);
  if (occurred) return occurred;
  const created = eventTimestamp(a.created_at || a.occurred_at) - eventTimestamp(b.created_at || b.occurred_at);
  if (created) return created;
  return String(a.id || "").localeCompare(String(b.id || ""));
}

/**
 * Read a stable, bounded snapshot of a learner's complete evidence history.
 * created_at is server-generated; freezing it at request start prevents rows
 * added while the pages are being read from shifting offset pagination.
 * The newest records are fetched first when the safety bound is exceeded.
 */
export async function fetchProjectionHistory(db, userId, options = {}) {
  const pageSize = Math.max(1, Math.floor(Number(options.pageSize) || LEARNING_PROJECTION_PAGE_SIZE));
  const maxRecords = Math.max(1, Math.floor(Number(options.maxRecords) || MAX_PROJECTION_EVENTS));
  const snapshotAt = typeof options.snapshotAt === "string" ? options.snapshotAt : new Date().toISOString();
  const rows = [];
  let totalRecords = 0;
  let offset = 0;

  while (offset < maxRecords) {
    const requested = Math.min(pageSize, maxRecords - offset);
    const selection = offset === 0
      ? db.from("learning_evidence_events").select(LEARNING_EVENT_COLUMNS, { count: "exact" })
      : db.from("learning_evidence_events").select(LEARNING_EVENT_COLUMNS);
    const { data, error, count } = await selection
      .eq("user_id", userId)
      .lte("created_at", snapshotAt)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + requested - 1);

    if (error) return { rows: [], totalRecords, complete: false, snapshotAt, error };
    const page = data || [];
    if (offset === 0) {
      if (!Number.isInteger(count)) {
        return { rows: [], totalRecords: 0, complete: false, snapshotAt, error: { code: "COUNT_UNAVAILABLE" } };
      }
      totalRecords = count;
    }
    rows.push(...page);
    offset += page.length;

    if (rows.length >= totalRecords || page.length < requested) break;
    if (!page.length) break;
  }

  return {
    rows,
    totalRecords,
    complete: rows.length >= totalRecords,
    snapshotAt,
    error: null,
  };
}

export function projectConcepts(events) {
  // Establish a stable chronological order even when multiple events share a timestamp.
  const chronological = [...events].sort(compareLearningEvents);
  const unique = new Map();
  for (const event of chronological) {
    const key = [event.subject_area, event.concept_key, event.assessment_key, event.context_key || ""].join("|");
    const previous = unique.get(key);
    if (!previous || compareLearningEvents(event, previous) > 0) unique.set(key, event);
  }
  const grouped = new Map();
  for (const event of unique.values()) {
    const key = event.subject_area + "|" + event.concept_key;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(event);
  }
  return [...grouped.values()].map(items => {
    items.sort(compareLearningEvents);
    let currentIndependentStreak = 0;
    for (const event of items) {
      if (event.outcome === "correct" && isServerVerifiedIndependent(event)) currentIndependentStreak += 1;
      else currentIndependentStreak = 0;
    }
    const latest = items[items.length - 1];
    const independentCorrect = items.filter(e => e.outcome === "correct" && isServerVerifiedIndependent(e)).length;
    // Historical mastery and current review need are separate. A later miss
    // schedules review; it does not erase the two distinct correct checks.
    const status = independentCorrect >= 2 ? "secure" : items.length ? "developing" : "unassessed";
    const reviewStatus = latest.outcome === "correct" && isServerVerifiedIndependent(latest)
      ? "scheduled"
      : "needs_review";
    return {
      subject_area: latest.subject_area,
      concept_key: latest.concept_key,
      concept: latest.concept,
      status,
      review_status: reviewStatus,
      independence_basis: latest.independence_basis || "unknown",
      attempts: items.length,
      independent_correct_checks: independentCorrect,
      current_independent_streak: currentIndependentStreak,
      last_outcome: latest.outcome,
      last_evidence_at: latest.occurred_at,
      last_event: latest,
    };
  }).sort((a,b) => eventTimestamp(b.last_evidence_at) - eventTimestamp(a.last_evidence_at));
}
export function reviewDueAt(concept) {
  const latest = concept.last_event;
  if (!latest) return null;
  let hours;
  if (latest.outcome === "incorrect") hours = REVIEW_INTERVALS_HOURS.incorrect;
  else if (latest.outcome === "partial") hours = REVIEW_INTERVALS_HOURS.partial;
  else if (latest.outcome === "correct" && isServerVerifiedIndependent(latest)) {
    const streak = Math.max(1, concept.current_independent_streak || 1);
    hours = REVIEW_INTERVALS_HOURS.independentCorrect[Math.min(streak, 4) - 1];
  } else hours = REVIEW_INTERVALS_HOURS.partial;
  return new Date(Date.parse(latest.occurred_at) + hours * 3600000).toISOString();
}
