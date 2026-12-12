import fs from "node:fs";
import assert from "node:assert/strict";
import {
  EINSTEIN_GPU_R2_CASES,
  EINSTEIN_GPU_R2_COMMAND,
  evaluateEinsteinGpuR2Response,
  isEinsteinGpuR2BenchmarkCommand,
  parseEinsteinGpuR2Json,
  summarizeEinsteinGpuR2Provider,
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

console.log("Einstein GPU Benchmark R2 validation passed: 30 bounded synthetic tasks, strict command matching, objective checks, rubric indicators and provider summaries.");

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
const quotaPosition = agentSource.indexOf("consume_ask_quota");
assert.ok(r2HandlerPosition > 0 && quotaPosition > r2HandlerPosition, "R2 must execute before learner quota consumption.");
console.log("Einstein GPU Benchmark R2 Agent isolation and production/preview parity checks passed.");
