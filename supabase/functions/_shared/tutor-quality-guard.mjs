/**
 * Narrow Tutor response-quality guard for circular count checks.
 *
 * Removes only the final learner-facing question when the question asks
 * for a count that is explicitly supplied in its own "if you had N units"
 * premise. Explanations, direct answers, and other question forms are kept.
 */
const TAUTOLOGICAL_COUNT_CHECK =
  /\bhow many\s+(?:tiny\s+)?([a-z][a-z-]*)\b[\s\S]{0,180}\bif\s+(?:you|we|i)\s+(?:had|have|held|hold)\s+\d+\s+\1\b/i;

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
