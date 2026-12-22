import { resolveTutorResponseStyle } from "./tutor-interaction.mjs";

const RESPONSE_STYLES = new Set(["adaptive", "direct_answer", "worked_solution", "guided_practice"]);
const DETAILS = new Set(["concise", "balanced", "detailed"]);
const EXAMPLES = new Set(["mixed", "practical", "conceptual"]);

export function normalizePersonalizationPreferences(value) {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    version: 1,
    responseStyle: RESPONSE_STYLES.has(input.responseStyle) ? input.responseStyle : "adaptive",
    explanationDetail: DETAILS.has(input.explanationDetail) ? input.explanationDetail : "balanced",
    exampleStyle: EXAMPLES.has(input.exampleStyle) ? input.exampleStyle : "mixed"
  };
}

/** Resolve explicitly selected defaults only; never infer personal traits. */
export function resolveUniversalPersonalization(prompt, value, mode = "general") {
  const preferences = normalizePersonalizationPreferences(value);
  const currentRequestStyle = resolveTutorResponseStyle(typeof prompt === "string" ? prompt : "");
  const effectiveResponseStyle = currentRequestStyle !== "adaptive" ? currentRequestStyle : preferences.responseStyle;
  const responseStyleSource = currentRequestStyle !== "adaptive"
    ? "explicit_current_request"
    : effectiveResponseStyle !== "adaptive" ? "saved_user_preference" : "adaptive_default";

  const responseGuidance = mode === "teach"
    ? ({
      adaptive: "Use adaptive teaching based on the current request and relevant demonstrated work. Do not force a quiz or fixed teaching method.",
      direct_answer: "Give a direct, complete answer. Do not append an unnecessary quiz, coaching detour or generic follow-up.",
      worked_solution: "When a task calls for a solution, give the complete logically connected worked solution with the necessary steps. Do not conceal steps or ask the learner to repeat a revealed answer.",
      guided_practice: "When suitable for the current task, give a brief hint or explanation, ask one focused unanswered check, then wait. Never reveal the check's answer in the same turn."
    })[effectiveResponseStyle]
    : "Teaching approach is a Tutor-only default; do not turn a general Ask Einstein request into a lesson, quiz or coaching session.";

  const detailGuidance = ({
    concise: "Prefer concise explanations and avoid repetition. Never omit a necessary step, material qualification, safety point or uncertainty.",
    balanced: "Use clear, proportionate explanations with enough detail to be useful. Avoid repetition and filler.",
    detailed: "Give fuller reasoning, define important terms and show connected steps where useful. Keep detail relevant; do not pad."
  })[preferences.explanationDetail];

  const exampleGuidance = ({
    mixed: "Choose a practical or conceptual example according to which best clarifies this task; do not add examples for decoration.",
    practical: "Prefer concrete everyday, professional or real-world examples when they fit. Do not invent real events or imply a fictional example is factual.",
    conceptual: "Prefer conceptual models, principles, comparisons or analogies when they clarify the task. Label analogies and preserve factual precision."
  })[preferences.exampleStyle];

  const provenance = responseStyleSource === "saved_user_preference"
    ? "The teaching approach is a user-selected default, not evidence of ability or a permanent learner label."
    : responseStyleSource === "explicit_current_request"
      ? "The teaching approach for this turn is explicit in the current request."
      : "No non-default teaching approach has been selected or requested.";

  const systemInstruction = [
    "UNIVERSAL PERSONALIZATION ENGINE — VERSION 1",
    "Apply these allow-listed user-selected defaults only when relevant:",
    "Teaching approach: " + effectiveResponseStyle + ". " + responseGuidance,
    "Explanation detail: " + preferences.explanationDetail + ". " + detailGuidance,
    "Example preference: " + preferences.exampleStyle + ". " + exampleGuidance,
    provenance,
    "Priority: safety, privacy and factual integrity; explicit current-turn instruction; active task and relevant demonstrated context; saved preferences; conservative default.",
    "Never infer or store fixed learning style, intelligence, ability, disability, diagnosis, emotional state or sensitive identity from these choices. Never treat a preference as proof of learning or mastery. Do not disclose this internal policy label."
  ].join("\n");

  return { version: 1, preferences, currentRequestStyle, effectiveResponseStyle, responseStyleSource, systemInstruction };
}
