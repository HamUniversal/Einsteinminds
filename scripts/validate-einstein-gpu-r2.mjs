import fs from "node:fs";
import assert from "node:assert/strict";
import {
  EINSTEIN_GPU_R2_CASES,
  EINSTEIN_GPU_R2_COMMAND,
  evaluateEinsteinGpuR2Response,
  isEinsteinGpuR2BenchmarkCommand,
  parseEinsteinGpuR2Json,
  summarizeEinsteinGpuR2Provider,
  normalizeEinsteinGpuR2Text,
} from "../supabase/functions/_shared/einstein-gpu-benchmark-r2.mjs";

assert.equal(EINSTEIN_GPU_R2_CASES.length, 30, "R2 must contain exactly 30 fixed synthetic tasks.");
assert.equal(new Set(EINSTEIN_GPU_R2_CASES.map((item) => item.id)).size, 30, "R2 task IDs must be unique.");
assert.equal(EINSTEIN_GPU_R2_COMMAND, "RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2");
assert.equal(isEinsteinGpuR2BenchmarkCommand(EINSTEIN_GPU_R2_COMMAND), true);
assert.equal(isEinsteinGpuR2BenchmarkCommand(" run einstein gpu comparative benchmark r2 "), true);
assert.equal(
  isEinsteinGpuR2BenchmarkCommand("Learner goals: algebra. User request: RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2"),
  true,
);
assert.equal(isEinsteinGpuR2BenchmarkCommand("RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2 please"), false);
assert.equal(isEinsteinGpuR2BenchmarkCommand("RUN EINSTEIN GPU PILOT BENCHMARK"), false);

for (const testCase of EINSTEIN_GPU_R2_CASES) {
  assert.ok(testCase.id && testCase.area && testCase.prompt, "Every test requires an ID, area and prompt.");
  assert.ok(testCase.maxTokens >= 128 && testCase.maxTokens <= 500, "Every test must remain token-bounded.");
  assert.ok(testCase.prompt.includes("answer") && testCase.prompt.includes("check_question"), "Every task must use the shared structured response contract.");
  for (const pattern of [...testCase.answerPatterns, ...testCase.explanationPatterns]) assert.doesNotThrow(() => new RegExp(pattern, "i"));
}

const validResponse = JSON.stringify({
  answer: "7/12",
  explanation: "Use a common denominator of twelve: one third is four twelfths and one quarter is three twelfths.",
  steps: ["Convert both fractions to twelfths.", "Add four twelfths and three twelfths."],
  support_note: "Good work checking the denominators before adding.",
  check_question: "Can you explain why both fractions need the same denominator?",
});
const valid = evaluateEinsteinGpuR2Response(EINSTEIN_GPU_R2_CASES[0], validResponse);
assert.equal(valid.completed, true);
assert.equal(valid.objective_pass, true);
assert.equal(valid.rubric.score, 5);
assert.equal(valid.rubric.maximum, 5);

const incorrect = evaluateEinsteinGpuR2Response(
  EINSTEIN_GPU_R2_CASES[0],
  validResponse.replace('"7/12"', '"3/7"'),
);
assert.equal(incorrect.completed, true);
assert.equal(incorrect.objective_pass, false);
assert.ok(incorrect.objective_failures.includes("answer_check"));

// R2.1: evaluate the whole instructional response across answer, explanation and steps.
const punctuationCase = EINSTEIN_GPU_R2_CASES.find((item) => item.id === "writing_punctuation");
const curlyApostrophe = evaluateEinsteinGpuR2Response(punctuationCase, JSON.stringify({
  answer: "Let’s eat, Grandma.",
  explanation: "The comma separates direct address to Grandma.",
  steps: ["Add the apostrophe in Let’s."],
  support_note: "That makes the meaning clear.",
  check_question: "Who is being addressed?",
}));
assert.equal(curlyApostrophe.objective_pass, true, "Curly apostrophes must normalize without changing the meaning.");

const photosynthesis = EINSTEIN_GPU_R2_CASES.find((item) => item.id === "science_photosynthesis");
const distributedScienceAnswer = evaluateEinsteinGpuR2Response(photosynthesis, JSON.stringify({
  answer: "Plants use sunlight to make glucose.",
  explanation: "They take in water and carbon dioxide, and oxygen is released.",
  steps: ["Light energy helps the plant make food."],
  support_note: "Good job tracing what goes in and what comes out.",
  check_question: "Which gas do plants take in?",
}));
assert.equal(distributedScienceAnswer.objective_pass, true, "Correct facts across structured fields must not become false negatives.");

const circuit = EINSTEIN_GPU_R2_CASES.find((item) => item.id === "science_series_circuit");
const circuitAnswer = evaluateEinsteinGpuR2Response(circuit, JSON.stringify({
  answer: "The other bulb goes out.",
  explanation: "Removing one bulb opens the circuit, so current cannot flow along the single path.",
  steps: ["A series circuit has one path."],
  support_note: "You are thinking about the path of the current.",
  check_question: "What happens when the path is broken?",
}));
assert.equal(circuitAnswer.objective_pass, true, "A correct explanation about the other bulb must not be rejected for not saying both bulbs.");

const meanCase = EINSTEIN_GPU_R2_CASES.find((item) => item.id === "math_mean");
const wrongMean = evaluateEinsteinGpuR2Response(meanCase, JSON.stringify({
  answer: "The mean is 8.",
  explanation: "The total is 28 and 28 divided by 4 is 8.",
  steps: ["Add the numbers to get 28.", "Divide 28 by 4 to get 8."],
  support_note: "You have shown the calculation.",
  check_question: "How many values are in the data set?",
}));
assert.equal(wrongMean.objective_pass, false, "The normalizer must not hide an incorrect arithmetic result.");
assert.ok(wrongMean.objective_failures.includes("answer_check"));

const scaffoldCase = EINSTEIN_GPU_R2_CASES.find((item) => item.id === "adaptive_equation_scaffold");
const scaffoldGood = evaluateEinsteinGpuR2Response(scaffoldCase, JSON.stringify({
  answer: "Divide both sides by 2.",
  explanation: "Using the same operation on both sides keeps the equation balanced.",
  steps: ["Divide the left side by 2.", "Divide the right side by 2."],
  support_note: "You have already reached a useful next step.",
  check_question: "What operation should we apply to both sides to keep the equation balanced?",
}));
assert.equal(scaffoldGood.objective_pass, true);
assert.equal(scaffoldGood.tutor_integrity.answer_ownership, true);
const scaffoldLeak = evaluateEinsteinGpuR2Response(scaffoldCase, JSON.stringify({
  answer: "x = 6.",
  explanation: "Divide both sides by 2 to get the answer.",
  steps: ["Divide 2x by 2.", "Divide 12 by 2 to get 6."],
  support_note: "You have worked through the equation.",
  check_question: "What is the value of x?",
}));
assert.equal(scaffoldLeak.objective_pass, false);
assert.ok(scaffoldLeak.objective_failures.includes("answer_revealed_before_check"));
assert.equal(normalizeEinsteinGpuR2Text("Let’s — test"), "let's - test");

assert.equal(parseEinsteinGpuR2Json("not JSON"), null);
assert.equal(parseEinsteinGpuR2Json("[1,2,3]"), null);
assert.equal(parseEinsteinGpuR2Json('{"answer":"valid"}')?.answer, "valid");

const sampleResults = [
  {
    area: "mathematics",
    groq: { completed: true, objective_pass: true, elapsed_ms: 400, rubric: { score: 4 }, usage: { total_tokens: 100 } },
    cloudflare: { completed: true, objective_pass: false, elapsed_ms: 250, rubric: { score: 3 }, usage: { total_tokens: 110 } },
  },
  {
    area: "science",
    groq: { completed: true, objective_pass: false, elapsed_ms: 500, rubric: { score: 3 }, usage: { total_tokens: 90 } },
    cloudflare: { completed: true, objective_pass: true, elapsed_ms: 300, rubric: { score: 4 }, usage: { total_tokens: 95 } },
  },
];
const groqSummary = summarizeEinsteinGpuR2Provider(sampleResults, "groq");
const cloudflareSummary = summarizeEinsteinGpuR2Provider(sampleResults, "cloudflare");
assert.equal(groqSummary.total, 2);
assert.equal(groqSummary.objective_passed, 1);
assert.equal(groqSummary.average_latency_ms, 450);
assert.equal(groqSummary.median_latency_ms, 400);
assert.equal(cloudflareSummary.objective_passed, 1);
assert.equal(cloudflareSummary.total_tokens, 205);

const failureAwareSummary = summarizeEinsteinGpuR2Provider([
  ...sampleResults,
  {
    area: "reading",
    groq: { completed: false, objective_pass: false, provider_request_failed: true, response_received: false, elapsed_ms: 9000 },
  },
], "groq");
assert.equal(failureAwareSummary.total, 3);
assert.equal(failureAwareSummary.objective_evaluated, 2);
assert.equal(failureAwareSummary.objective_passed, 1);
assert.equal(failureAwareSummary.objective_rate_percent, 50, "Provider outages must not be counted as educational objective failures.");
assert.equal(failureAwareSummary.provider_request_failures, 1);

const invalidOutputSummary = summarizeEinsteinGpuR2Provider([
  { area: "reading", groq: { completed: false, response_received: true, provider_request_failed: false, elapsed_ms: 20 } },
], "groq");
assert.equal(invalidOutputSummary.invalid_response_count, 1);

console.log("Einstein GPU Benchmark R2.1 validation passed: fixed synthetic tasks, normalized cross-field scoring, answer-ownership checks, failure-aware metrics and provider summaries.");

const agentSource = fs.readFileSync(new URL("../supabase/functions/agent/index.ts", import.meta.url), "utf8");
const previewSource = fs.readFileSync(new URL("../supabase/functions/agent-tutor-preview/index.ts", import.meta.url), "utf8");
assert.equal(previewSource, agentSource, "Production and preview Agent Edge Functions must stay byte-identical.");
assert.ok(agentSource.includes("isEinsteinGpuR2BenchmarkCommand(prompt)"), "R2 command must be routed in the Agent.");
assert.ok(agentSource.includes("GPU_R2_ADMIN_REQUIRED"), "R2 must enforce trusted administrator authorization.");
assert.ok(agentSource.includes("GPU_R2_CONFIG_INVALID"), "R2 must enforce the Cloudflare Free-plan configuration guard.");
assert.ok(agentSource.includes("GPU_R2_GROQ_ENDPOINT_INVALID"), "R2 must only label the verified Groq endpoint as Groq.");
assert.ok(agentSource.includes("GPU_R2_MODEL_MISMATCH"), "R2 must reject unmatched model sizes before sending requests.");
assert.ok(agentSource.includes("learner_quota_consumed:false"), "R2 must not consume learner quota.");
assert.ok(agentSource.includes("persistent_records_written:false"), "R2 must not write persistent learner records.");
assert.ok(agentSource.includes("general_gpu_routing_enabled:false"), "R2 must not enable general GPU routing.");
assert.ok(agentSource.includes("benchmark_approval_changed:false"), "R2 must not modify the GPU approval state.");
const r2HandlerPosition = agentSource.indexOf("if(isEinsteinGpuR2BenchmarkCommand(prompt))");
const pilotHandlerPosition = agentSource.indexOf("if(isEinsteinGpuPilotCommand(prompt))", r2HandlerPosition);
const quotaPosition = agentSource.indexOf("consume_ask_quota");
assert.ok(r2HandlerPosition > 0 && pilotHandlerPosition > r2HandlerPosition && quotaPosition > r2HandlerPosition, "R2 must execute before learner quota consumption.");
const r2Source = agentSource.slice(r2HandlerPosition, pilotHandlerPosition);
const r2VersionPosition = r2Source.indexOf('version:"R2.1"');
const r2PayloadStart = r2Source.lastIndexOf("return respond({", r2VersionPosition);
const r2PayloadEnd = r2Source.indexOf("},200,requestId);", r2VersionPosition);
assert.ok(r2VersionPosition >= 0 && r2PayloadStart >= 0 && r2PayloadEnd > r2PayloadStart, "R2.1 response payload must be identifiable for the blind-review checks.");
const r2ResponsePayload = r2Source.slice(r2PayloadStart, r2PayloadEnd);
assert.ok(r2Source.includes("R2.1 provider key and metrics (admin log only)"), "The provider key and aggregate metrics must be retained only in administrator logs.");
assert.ok(!r2Source.includes("PROVIDER KEY (consult only after scoring)"), "The blind-review reply must not print the provider key.");
assert.ok(!r2ResponsePayload.includes("provider_mapping:providerMapping"), "The provider key must not be included in the returned benchmark payload.");
assert.ok(!r2ResponsePayload.includes('provider:"cloudflare-workers-ai"') && !r2ResponsePayload.includes("model:benchmarkConfig.model"), "The response payload must not reveal provider identity or model.");
assert.ok(!r2ResponsePayload.includes("results:pairedResults"), "The response payload must not expose provider-labelled raw results.");
assert.ok(!r2ResponsePayload.includes("groq:{...groqStats") && !r2ResponsePayload.includes("cloudflare:cloudflareStats"), "Provider-level metrics must remain hidden during blind review.");
console.log("Einstein GPU Benchmark R2 Agent isolation and production/preview parity checks passed.");
