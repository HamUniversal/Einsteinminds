import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorAdaptivePlan, resolveTutorResponseStyle } from "./tutor-interaction.mjs";

Deno.test("acknowledges explicitly stated frustration before the teaching response", () => {
  const prompt = "I'm still frustrated. Why does the denominator stay 4?";
  const reply = "Because the denominator tells us how many equal parts there are.\n\nWhat does the 4 represent?";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (!result.startsWith("I hear you—this is frustrating.")) {
    throw new Error("The acknowledgement must appear before the explanation.");
  }
  if (!result.endsWith("What does the 4 represent?")) {
    throw new Error("The original single check question must remain unchanged at the end.");
  }
});

Deno.test("does not duplicate an acknowledgement already present in the first sentence", () => {
  const prompt = "I'm frustrated by this problem.";
  const reply = "I hear you—this is frustrating. Let's try a smaller example.\n\nWhat is one quarter?";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (result !== reply) throw new Error("An existing acknowledgement must not be duplicated.");
});

Deno.test("acknowledges explicit confusion using a different explanation cue", () => {
  const prompt = "I'm still confused. I don't understand this part.";
  const reply = "The denominator names the equal-sized parts of one whole.\n\nWhat does the denominator count?";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (!result.startsWith("I hear you—this part is confusing.")) {
    throw new Error("Explicit confusion should be acknowledged.");
  }
});

Deno.test("does not infer a learner emotion from quoted third-person material", () => {
  const prompt = "Explain why the character says, 'I'm frustrated,' in this story.";
  const reply = "The character is expressing frustration about the situation.";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (result !== reply) throw new Error("Quoted third-person material must not trigger a learner acknowledgement.");
});

Deno.test("leaves ordinary prompts and responses unchanged", () => {
  const prompt = "Why does the denominator stay 4?";
  const reply = "The denominator tells us the number of equal parts.";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (result !== reply) throw new Error("Ordinary prompts must remain unchanged.");
});


Deno.test("honours an explicit direct-answer request without forcing a quiz", () => {
  const style = resolveTutorResponseStyle("Just give me the answer. No more questions.");
  if (style !== "direct_answer") throw new Error("A direct-answer request must not be routed into interactive practice.");
});

Deno.test("recognizes an ordinary explicit answer request", () => {
  const style = resolveTutorResponseStyle("Show me the answer, please.");
  if (style !== "direct_answer") throw new Error("A plain request for the answer should receive the answer.");
});

Deno.test("routes a complete step-by-step request to a worked solution", () => {
  const style = resolveTutorResponseStyle("Show me the complete step-by-step solution.");
  if (style !== "worked_solution") throw new Error("A full worked-solution request must be honoured.");
});

Deno.test("routes explicit quiz requests to one-at-a-time guided practice", () => {
  const style = resolveTutorResponseStyle("Quiz me one question at a time and do not reveal the answer.");
  if (style !== "guided_practice") throw new Error("Explicit quiz requests must use guided practice.");
});

Deno.test("learner agency takes priority over a phrase that mentions the answer", () => {
  const style = resolveTutorResponseStyle("Don't just give me the answer—let me try first.");
  if (style !== "guided_practice") throw new Error("A request to try independently must not be classified as direct-answer mode.");
});

Deno.test("ordinary explanation requests remain adaptive rather than forced into a quiz", () => {
  const style = resolveTutorResponseStyle("Explain why the denominator stays the same when adding fractions.");
  if (style !== "adaptive") throw new Error("A normal explanation request should use adaptive response selection.");
});

Deno.test("supports explicit response preferences in supported non-English languages", () => {
  const direct = resolveTutorResponseStyle("Solo la respuesta, sin explicación.");
  const guided = resolveTutorResponseStyle("Quiero practicar; no me des la respuesta.");
  const worked = resolveTutorResponseStyle("Resuelve el problema paso a paso.");
  const chineseDirect = resolveTutorResponseStyle("只要答案，不要解释。");
  if (direct !== "direct_answer" || guided !== "guided_practice" || worked !== "worked_solution" || chineseDirect !== "direct_answer") {
    throw new Error("Spanish response-style instructions must be recognized consistently.");
  }
});

Deno.test("recognizes explicit response preferences across the 14-language interface", () => {
  const fixtures = [
    ["проверь меня", "guided_practice"],
    ["dame la respuesta", "direct_answer"],
    ["donne-moi la réponse", "direct_answer"],
    ["gib mir die antwort", "direct_answer"],
    ["dammi la risposta", "direct_answer"],
    ["me dê a resposta", "direct_answer"],
    ["只要答案", "direct_answer"],
    ["こんにちは。答えだけ", "direct_answer"],
    ["adım adım çöz", "worked_solution"],
    ["أعطني الإجابة", "direct_answer"],
    ["クイズを出して", "guided_practice"],
    ["답만", "direct_answer"],
    ["सिर्फ उत्तर", "direct_answer"],
    ["suluhisho hatua kwa hatua", "worked_solution"]
  ];
  for (const [prompt, expected] of fixtures) {
    const actual = resolveTutorResponseStyle(prompt);
    if (actual !== expected) throw new Error("Localized request style was not recognized: " + prompt + " -> " + actual);
  }
});

Deno.test("defaults safely for empty or non-string input", () => {
  if (resolveTutorResponseStyle("") !== "adaptive" || resolveTutorResponseStyle(null) !== "adaptive") {
    throw new Error("Missing input must use adaptive style without throwing.");
  }
});


Deno.test("R51 routes a simple explanation to the economical standard response path",()=>{const p=resolveAskResponsePlan("What is photosynthesis?","general");if(p.task!=="explain"||p.modelTier!=="economical"||p.outputDepth!=="standard"||p.maxTokens!==1600)throw new Error("Simple explanation route failed.");});
Deno.test("R51 routes complex code debugging to deeper reasoning and a larger answer budget",()=>{const p=resolveAskResponsePlan("Debug this production TypeScript race condition and refactor the retry logic.","code");if(p.task!=="code"||p.complexity!=="advanced"||p.modelTier!=="deep"||p.maxTokens!==3200)throw new Error("Advanced code route failed.");});
Deno.test("R51 routes research, analysis and debate modes to the deeper model tier",()=>{for(const m of ["research","analyze","debate"])if(resolveAskResponsePlan("Explain the topic and evaluate arguments.",m).modelTier!=="deep")throw new Error("Deep analytical route missing: "+m);});
Deno.test("R51 honours explicit answer-only instructions with a compact output budget",()=>{const p=resolveAskResponsePlan("What is 8 times 7? Just the answer, no explanation.","math");if(p.outputDepth!=="compact"||p.maxTokens!==700)throw new Error("Answer-only budget not respected.");});
Deno.test("R51 preserves the requested translation mode",()=>{const p=resolveAskResponsePlan("Translate this sentence into Spanish.","translate");if(p.task!=="translate"||p.modelTier!=="economical")throw new Error("Translation route failed.");});
Deno.test("R51 keeps detailed multi-part tasks proportionately structured",()=>{const p=resolveAskResponsePlan("Please prepare a comprehensive plan:\n1. Assess the current position\n2. Compare options\n3. Explain trade-offs\n4. Recommend next steps","general");const r=resolveAskResponsePlan("Please prepare a comprehensive plan:\n1. Assess the current position\n2. Compare options\n3. Explain trade-offs\n4. Recommend next steps","general");if(r.outputDepth!=="detailed"||r.complexity!=="advanced"||r.maxTokens!==3200)throw new Error("Multi-part route failed.");});
Deno.test("R51 routing is deterministic, request-local and safe on missing input",()=>{const p=resolveAskResponsePlan(null,"not-a-mode");if(p.task!=="answer"||p.systemInstruction.includes("learner profile"))throw new Error("Safe R51 routing failed.");});

Deno.test("R53 saved preference applies when the current request is neutral", () => {
  const plan = resolveTutorAdaptivePlan("Explain this concept.", { lastCheck: "incorrect" }, "adaptive", "direct_answer");
  if (plan.strategy !== "respect_direct_answer" || plan.evidenceBasis !== "saved_user_preference" ||
    !plan.systemInstruction.includes("user-selected default")) {
    throw new Error("Saved defaults must be transparent and must not be presented as assessed ability.");
  }
});

Deno.test("R53 explicit current-turn practice overrides a saved direct-answer preference", () => {
  const plan = resolveTutorAdaptivePlan("Quiz me one question at a time.", null, "guided_practice", "direct_answer");
  if (plan.strategy !== "guided_practice" || plan.evidenceBasis !== "explicit_current_request") {
    throw new Error("The current explicit request must override the saved preference.");
  }
});

Deno.test("R53 explicit direct-answer requests override a prior incorrect outcome", () => {
  const plan = resolveTutorAdaptivePlan("Just give me the answer. No more questions.", { lastCheck: "incorrect" }, "direct_answer");
  if (plan.strategy !== "respect_direct_answer" || !plan.systemInstruction.includes("Do not append a quiz")) {
    throw new Error("The latest explicit request must outrank prior Tutor state.");
  }
});

Deno.test("R53 worked-solution requests remain complete after a prior correct check", () => {
  const plan = resolveTutorAdaptivePlan("Show the complete worked solution.", { lastCheck: "correct" }, "worked_solution");
  if (plan.strategy !== "complete_worked_solution") throw new Error("A worked solution must not be reduced to guided practice.");
});

Deno.test("R53 guided practice preserves one unanswered check", () => {
  const plan = resolveTutorAdaptivePlan("Quiz me one question at a time.", { lastCheck: "incorrect" }, "guided_practice");
  if (plan.strategy !== "guided_practice" || !plan.systemInstruction.includes("exactly one focused unanswered check")) {
    throw new Error("Guided practice must preserve the learner's next attempt.");
  }
});

Deno.test("R53 explicit confusion changes the representation rather than repeating the explanation", () => {
  const plan = resolveTutorAdaptivePlan("I'm still confused. Explain it a different way.", { lastCheck: "correct" }, "adaptive");
  if (plan.strategy !== "change_representation" || !plan.systemInstruction.includes("Do not repeat the same explanation")) {
    throw new Error("Explicit confusion must trigger a different teaching route.");
  }
});

Deno.test("R53 simpler-explanation requests are temporary and do not change learner level", () => {
  const plan = resolveTutorAdaptivePlan("This is too difficult; explain it more simply.", { learnerLevel: "advanced" }, "adaptive");
  if (plan.strategy !== "reduce_explanation_load" || !plan.systemInstruction.includes("do not lower or persistently change the learner level")) {
    throw new Error("A simpler explanation request must not rewrite learner level.");
  }
});

Deno.test("R53 challenge requests adjust only the current example", () => {
  const plan = resolveTutorAdaptivePlan("This is too easy. Challenge me with something harder.", { learnerLevel: "beginner" }, "adaptive");
  if (plan.strategy !== "increase_local_challenge" || !plan.systemInstruction.includes("current turn only")) {
    throw new Error("A challenge request must not infer persistent mastery.");
  }
});

Deno.test("R53 prior incorrect outcomes require transcript confirmation", () => {
  const plan = resolveTutorAdaptivePlan("Can we keep learning?", { lastCheck: "incorrect" }, "adaptive");
  if (plan.strategy !== "repair_demonstrated_gap" || plan.evidenceBasis !== "prior_tutor_state_requires_transcript_confirmation") {
    throw new Error("A previous incorrect response must guide repair, not become a learner label.");
  }
});

Deno.test("R53 partial outcomes address only the missing step", () => {
  const plan = resolveTutorAdaptivePlan("Continue.", { lastCheck: "partial" }, "adaptive");
  if (plan.strategy !== "complete_missing_step" || !plan.systemInstruction.includes("without restarting the whole lesson")) {
    throw new Error("Partial understanding must continue from the missing piece.");
  }
});

Deno.test("R53 correct outcomes advance without claiming mastery or repeating a check", () => {
  const plan = resolveTutorAdaptivePlan("Continue.", { lastCheck: "correct" }, "adaptive");
  if (plan.strategy !== "advance_to_unresolved_step" || !plan.systemInstruction.includes("Do not repeat the same check")) {
    throw new Error("A correct step must advance without redundant retesting.");
  }
});

Deno.test("R53 invalid or missing state does not infer mastery", () => {
  const plan = resolveTutorAdaptivePlan("Explain the concept.", { lastCheck: "mastered", understanding: "secure" }, "adaptive");
  if (plan.strategy !== "continue_current_goal" || plan.previousCheck !== "not_assessed"
    || !plan.systemInstruction.includes("Never infer feelings, preferences, mastery")) {
    throw new Error("Unrecognized state must fall back to an unassessed plan.");
  }
});
