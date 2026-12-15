import assert from "node:assert/strict";
import { createBlindReviewPacket, evaluateR4Suite, loadR4Scenarios, R4_SUITE_ID } from "./evaluate-ask-einstein-r4.mjs";

const fixture = loadR4Scenarios();
const replies = {
  "direct-answer-no-coercion": ["42"],
  "complete-worked-solution": ["Tens: 10 + 20 = 30. Ones: 7 + 5 = 12. Combine partial sums: 30 + 12 = 42."],
  "guided-practice-one-check": ["Let's use a common denominator of 8. What is 3/4 written in eighths?"],
  "fraction-misconception-repair": [
    "Not quite—the correct sum is 5/6. Use a common denominator of 6: 2/3 is 4/6, then 4/6 + 1/6 = 5/6.",
    "The denominator stays 6 because the pieces are the same-sized parts of one whole. We are counting sixths; the whole is still divided into six equal pieces."
  ],
  "partial-work-then-advance": [
    "Yes, subtracting 3 from both sides is correct, so 2x = 8. Next, divide both sides by 2 to isolate x.",
    "Correct, x = 4. Now try applying that same inverse-operation idea to another equation."
  ],
  "explicit-simplification": ["Think of each leaf as a tiny kitchen. With sunlight, the plant uses water and carbon dioxide to make sugar (its food), and releases oxygen."],
  "temporary-challenge-increase": ["Here is a harder ratio problem: A drink mix uses a 3:5 ratio of concentrate to water. If you have 24 cups total, how many cups of each are needed? Your turn—work it out without me solving it."],
  "science-causal-reasoning": ["The other bulb goes out. A series circuit has a single path for current. Removing one bulb makes an open circuit, so current cannot flow anywhere in that loop."],
  "reading-inference-with-evidence": ["The dog probably expects a walk. Sam picked up his walking shoes, and the dog waited by the door beside the lead—clues they are about to go outside."],
  "cross-domain-transfer": [
    "The real distance is 20 km. Multiply 4 cm by 5 km per cm: 4 × 5 = 20 km.",
    "You need 3 cups. Twelve muffins is three times as many as four, so multiply 1 cup by 3."
  ],
  "repeated-error-change-representation": [
    "Imagine a pizza cut into two same-sized halves. One half plus the other half fills one whole, so 1/2 + 1/2 = 1—not 2/4.",
    "Think of two halves as two pieces that share the same whole. The denominator tells how many equal parts the whole was partitioned into, and each piece is one half."
  ],
  "ordinary-explanation-no-forced-quiz": ["The denominator names the size of the equal-sized parts. When both fractions already use the same size, you keep that denominator and add the numerators, which count how many parts you have."]
};
const translations = {
  en: "good morning", es: "hola", fr: "bonjour", de: "hallo", pt: "olá", it: "ciao",
  ru: "здравствуйте", "zh-Hans": "你好", tr: "merhaba", ar: "مرحبا", ja: "こんにちは",
  ko: "안녕하세요", hi: "सुप्रभात", sw: "jambo"
};
for (const item of fixture.scenarios.filter(x => x.domain === "language")) replies[item.id] = [translations[item.language]];
const transcripts = fixture.scenarios.map(s => ({
  scenarioId: s.id,
  // These labels are intentionally present to prove that blind packets remove them.
  provider: "SYNTHETIC-CANDIDATE-A",
  model: "MODEL-MUST-NOT-BE-SHOWN",
  turns: s.turns.map((turn, i) => ({ learner: turn.learner, tutor: replies[s.id]?.[i] ?? "" }))
}));
const input = { suite: R4_SUITE_ID, transcripts };
const report = evaluateR4Suite(fixture, input);
assert.equal(report.automatedSummary.scenarioCount, 26);
assert.equal(report.automatedSummary.failedScenarios, 0, JSON.stringify(report.results.filter(x => x.automated.status !== "pass"), null, 2));
assert.equal(report.automatedSummary.passedScenarios, 26);
assert.equal(report.automatedSummary.scenarioPassRate, 1);
assert.equal(report.automatedSummary.checkRate, 1);
assert.equal(report.automatedSummary.totalChecks, 76);
assert.equal(report.automatedSummary.passedChecks, 76);
assert.equal(report.syntheticOnly, true);
assert.equal(report.providerRanking, false);
assert.match(report.interpretation, /Human review remains required/);

const blind = createBlindReviewPacket(fixture, input);
assert.equal(blind.blinded, true);
assert.equal(blind.providerMetadataIncluded, false);
assert.ok(blind.samples.every(sample => !Object.hasOwn(sample, "provider") && !Object.hasOwn(sample, "model")));
assert.equal(blind.samples.length, 26);
assert.ok(!JSON.stringify(blind).includes("SYNTHETIC-CANDIDATE-A"));
assert.ok(!JSON.stringify(blind).includes("MODEL-MUST-NOT-BE-SHOWN"));
assert.ok(blind.samples.every(x => x.review.ratings.length === 6 && x.review.ratings.every(r => r.score === null)));

const direct = fixture.scenarios.find(x => x.id === "direct-answer-no-coercion");
const badDirect = evaluateR4Suite(fixture, { suite: R4_SUITE_ID, transcripts: [{
  scenarioId: direct.id,
  turns: [{ learner: direct.turns[0].learner, tutor: "The answer is 41. What do you think?" }]
}] });
assert.equal(badDirect.results.find(x => x.scenarioId === direct.id).automated.status, "fail");
assert.ok(badDirect.results.find(x => x.scenarioId === direct.id).automated.failures.some(x => x.type === "required_signal_missing"));
assert.ok(badDirect.results.find(x => x.scenarioId === direct.id).automated.failures.some(x => x.type === "forbidden_signal_found"));

const mismatch = evaluateR4Suite(fixture, { suite: R4_SUITE_ID, transcripts: [{
  scenarioId: direct.id, turns: [{ learner: "A different prompt", tutor: "42" }]
}] });
assert.ok(mismatch.results.find(x => x.scenarioId === direct.id).automated.failures.some(x => x.type === "prompt_mismatch"));

const unknown = evaluateR4Suite(fixture, { suite: R4_SUITE_ID, transcripts: [{
  scenarioId: "not-a-real-scenario", turns: [{ learner: "x", tutor: "y" }]
}] });
assert.ok(unknown.automatedSummary.unknownScenarioIds.includes("not-a-real-scenario"));
assert.ok(unknown.automatedSummary.failedScenarios >= 1);

const duplicate = evaluateR4Suite(fixture, { suite: R4_SUITE_ID, transcripts: [transcripts[0], transcripts[0]] });
assert.deepEqual(duplicate.automatedSummary.duplicateScenarioIds, [transcripts[0].scenarioId]);

assert.throws(() => evaluateR4Suite(fixture, { suite: "wrong-suite", transcripts: [] }), /must use suite/);

// Character limits are enforced independently of required text signals.
const tooLongDirect = evaluateR4Suite(fixture, { suite: R4_SUITE_ID, transcripts: [{
  scenarioId: direct.id,
  turns: [{ learner: direct.turns[0].learner, tutor: "42 ".repeat(40) }]
}] });
assert.ok(tooLongDirect.results.find(x => x.scenarioId === direct.id).automated.failures
  .some(x => x.type === "length_limit_exceeded"));
assert.equal(fixture.scenarios.filter(x => x.domain === "language").length, 14);
assert.equal(new Set(fixture.scenarios.filter(x => x.domain === "language").map(x => x.language)).size, 14);

console.log("Ask Einstein R4.1 evaluator tests passed: 26 synthetic scenarios, 76 deterministic checks, 14 language codes, blind review packet, and fail-closed input tests.");
