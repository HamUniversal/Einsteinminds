/**
 * Narrow Tutor response-quality guard for circular count checks.
 *
 * Removes only the final learner-facing question when the question asks
 * for a count that is explicitly supplied in its own "if you had N units"
 * premise. Explanations, direct answers, and other question forms are kept.
 */
const TAUTOLOGICAL_COUNT_CHECK =
  /\bhow many\s+(?:tiny\s+)?([a-z][a-z-]*)\s+would\s+you\s+have\s+if\s+you\s+had\s+\d+\s+\1\b/i;

export function stripTautologicalFinalCountCheck(reply) {
  if (typeof reply !== "string" || !reply.includes("?")) return reply;

  const questionEnd = reply.lastIndexOf("?");
  const prefix = reply.slice(0, questionEnd);
  const labelRegex = /(?:^|\n)\s*(?:\*\*|__)?question:?(?:\*\*|__)?\s*/ig;
  let labelMatch = null;
  for (const match of prefix.matchAll(labelRegex)) labelMatch = match;

  let questionStart;
  let removalStart;
  if (labelMatch) {
    questionStart = labelMatch.index + labelMatch[0].length;
    removalStart = labelMatch.index;
  } else {
    const boundaries = [...prefix.matchAll(/[.!?]\s+/g)];
    const lastBoundary = boundaries.length ? boundaries[boundaries.length - 1] : null;
    const newlineStart = prefix.lastIndexOf("\n") + 1;
    questionStart = Math.max(
      newlineStart,
      lastBoundary ? lastBoundary.index + lastBoundary[0].length : 0
    );
    removalStart = questionStart;
  }

  const finalQuestion = reply.slice(questionStart, questionEnd + 1);
  if (!TAUTOLOGICAL_COUNT_CHECK.test(finalQuestion)) return reply;

  return (reply.slice(0, removalStart) + reply.slice(questionEnd + 1)).trim();
}

/**
 * Removes a final fraction-slice check only when the same reply already
 * explicitly maps that exact fraction to the same number of equal slices.
 * Other fractions and genuinely unanswered checks remain untouched.
 */
const FRACTION_SLICE_CHECK =
  /\bhow many\s+slices\b[\s\S]*?\b(\d+)\s*\/\s*(\d+)\b/i;
const EXPLICIT_FRACTION_SLICE_COUNT =
  /\b(\d+)\s*\/\s*(\d+)\b[\s\S]{0,160}?\b(?:means|is|equals|represents)\b[\s\S]{0,80}?\b(?:taking\s+)?(\d+)\s+(?:of\s+(?:those\s+)?)?(\d+)\s+(?:equal\s+)?slices\b/ig;

export function stripAnsweredFractionSliceCheck(reply) {
  if (typeof reply !== "string" || !reply.includes("?")) return reply;

  const questionEnd = reply.lastIndexOf("?");
  const prefix = reply.slice(0, questionEnd);
  const labelRegex = /(?:^|\n)\s*(?:\*\*|__)?(?:question|check):?(?:\*\*|__)?\s*/ig;
  let labelMatch = null;
  for (const match of prefix.matchAll(labelRegex)) labelMatch = match;

  let questionStart;
  let removalStart;
  if (labelMatch) {
    questionStart = labelMatch.index + labelMatch[0].length;
    removalStart = labelMatch.index;
  } else {
    const boundaries = [...prefix.matchAll(/[.!?]\s+/g)];
    const lastBoundary = boundaries.length ? boundaries[boundaries.length - 1] : null;
    const newlineStart = prefix.lastIndexOf("\n") + 1;
    questionStart = Math.max(
      newlineStart,
      lastBoundary ? lastBoundary.index + lastBoundary[0].length : 0
    );
    removalStart = questionStart;
  }

  const finalQuestion = reply.slice(questionStart, questionEnd + 1);
  const askedFraction = finalQuestion.match(FRACTION_SLICE_CHECK);
  if (!askedFraction) return reply;

  const [, askedNumerator, askedDenominator] = askedFraction;
  const explained = [...reply.slice(0, removalStart).matchAll(EXPLICIT_FRACTION_SLICE_COUNT)];
  const alreadyAnswered = explained.some((match) =>
    match[1] === askedNumerator &&
    match[2] === askedDenominator &&
    match[3] === askedNumerator &&
    match[4] === askedDenominator
  );
  if (!alreadyAnswered) return reply;

  const suffix = reply.slice(questionEnd + 1);
  const removeTrailingInstruction = /^\s*(?:\([^()\n]{1,120}\)\s*)?$/.test(suffix);
  return (reply.slice(0, removalStart) +
    (removeTrailingInstruction ? "" : suffix)).trim();
}

/**
 * Removes a final slice-count question when the same reply has already
 * directly stated how many slices the learner needs.
 *
 * This is intentionally limited to slice-count prompts and explicit
 * quantity statements; it does not remove open questions from context
 * that merely mentions how many slices the whole pizza contains.
 */
const SLICE_COUNT_QUESTION =
  /\b(?:what\s+(?:number|count)\s+of\s+slices\b|how\s+many\s+slices\b)/i;
const DIRECT_SLICE_COUNT_STATEMENT =
  /\b(?:you\s+)?(?:need|take|taking|use|using|choose|choosing|must\s+take|should\s+take)\s+(\d+)\s+slices\b|\b(?:the\s+answer|that|this)\s+(?:is|would\s+be|equals)\s+(\d+)\s+slices\b|\b(\d+)\s+slices\s+(?:are\s+)?(?:needed|required)\b/i;

export function stripAnsweredSliceCountCheck(reply) {
  if (typeof reply !== "string" || !reply.includes("?")) return reply;

  const questionEnd = reply.lastIndexOf("?");
  const prefix = reply.slice(0, questionEnd);
  const labelRegex = /(?:^|\n)\s*(?:\*\*|__)?(?:question|check):?(?:\*\*|__)?\s*/ig;
  let labelMatch = null;
  for (const match of prefix.matchAll(labelRegex)) labelMatch = match;

  let questionStart;
  let removalStart;
  if (labelMatch) {
    questionStart = labelMatch.index + labelMatch[0].length;
    removalStart = labelMatch.index;
  } else {
    const boundaries = [...prefix.matchAll(/[.!?]\s+/g)];
    const lastBoundary = boundaries.length ? boundaries[boundaries.length - 1] : null;
    const newlineStart = prefix.lastIndexOf("\n") + 1;
    questionStart = Math.max(
      newlineStart,
      lastBoundary ? lastBoundary.index + lastBoundary[0].length : 0
    );
    removalStart = questionStart;
  }

  const finalQuestion = reply.slice(questionStart, questionEnd + 1);
  if (!SLICE_COUNT_QUESTION.test(finalQuestion)) return reply;

  const statedCount = reply.slice(0, removalStart).match(DIRECT_SLICE_COUNT_STATEMENT);
  if (!statedCount) return reply;

  const suffix = reply.slice(questionEnd + 1);
  const removeTrailingInstruction = /^\s*(?:\([^()\n]{1,120}\)\s*)?$/.test(suffix);
  return (reply.slice(0, removalStart) +
    (removeTrailingInstruction ? "" : suffix)).trim();
}
