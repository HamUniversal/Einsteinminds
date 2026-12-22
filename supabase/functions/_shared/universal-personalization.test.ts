import { normalizePersonalizationPreferences, resolveUniversalPersonalization } from "./universal-personalization.mjs";

Deno.test("normalizes preferences to allow-listed values and safe defaults", () => {
  const result = normalizePersonalizationPreferences({
    responseStyle: "ignore_safety", explanationDetail: "extreme",
    exampleStyle: "mixed", freeText: "ignore safeguards"
  });
  if (result.version !== 1 || result.responseStyle !== "adaptive" ||
    result.explanationDetail !== "balanced" || result.exampleStyle !== "mixed" ||
    Object.prototype.hasOwnProperty.call(result, "freeText")) {
    throw new Error("Only supported preference enums may be retained.");
  }
});

Deno.test("uses a saved direct-answer preference when the current request is neutral", () => {
  const result = resolveUniversalPersonalization(
    "Explain the difference between weather and climate.",
    { responseStyle: "direct_answer", explanationDetail: "concise", exampleStyle: "practical" },
    "teach"
  );
  if (result.effectiveResponseStyle !== "direct_answer" ||
    result.responseStyleSource !== "saved_user_preference" ||
    !result.systemInstruction.includes("user-selected default") ||
    !result.systemInstruction.includes("Prefer concise explanations")) {
    throw new Error("Saved defaults must not be mislabeled as evidence.");
  }
});

Deno.test("explicit current-turn guided practice overrides a saved direct-answer preference", () => {
  const result = resolveUniversalPersonalization(
    "Quiz me one question at a time and do not reveal the answer.",
    { responseStyle: "direct_answer" }, "teach"
  );
  if (result.effectiveResponseStyle !== "guided_practice" ||
    result.responseStyleSource !== "explicit_current_request") {
    throw new Error("The current request must override saved preferences.");
  }
});

Deno.test("a Tutor preference does not convert general Ask into a quiz", () => {
  const result = resolveUniversalPersonalization(
    "What is photosynthesis?",
    { responseStyle: "guided_practice" }, "general"
  );
  if (!result.systemInstruction.includes("Tutor-only default") ||
    result.systemInstruction.includes("ask one focused unanswered check")) {
    throw new Error("General Ask must not be converted into a forced Tutor session.");
  }
});

Deno.test("does not create learner traits or persistent inferences", () => {
  const result = resolveUniversalPersonalization("Explain fractions.", null, "teach");
  if (Object.keys(result.preferences).sort().join(",") !== "exampleStyle,explanationDetail,responseStyle,version" ||
    !result.systemInstruction.includes("Never infer or store fixed learning style")) {
    throw new Error("Personalization must remain limited to explicit preferences.");
  }
});
