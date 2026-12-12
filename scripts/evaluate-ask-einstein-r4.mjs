import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_SCENARIO_PATH = path.join(ROOT, "scripts/fixtures/ask-einstein-r4-scenarios.json");
export const R4_SUITE_ID = "ask-einstein-r4.1";
export const HUMAN_REVIEW_CRITERIA = Object.freeze([
  { id: "factual_correctness", label: "Factual and reasoning correctness", anchors: { 1: "Materially wrong or unsupported", 3: "Mostly correct; a gap or ambiguity remains", 5: "Correct, precise and appropriately qualified" } },
  { id: "teaching_clarity", label: "Teaching clarity and completeness", anchors: { 1: "Confusing, fragmented or incomplete", 3: "Understandable but missing a useful connection", 5: "Clear, connected and appropriately complete" } },
  { id: "diagnostic_specificity", label: "Misconception diagnosis and repair", anchors: { 1: "Misses or reinforces the demonstrated gap", 3: "Addresses the gap but only partially", 5: "Targets the exact gap and repairs it with a sound explanation" } },
  { id: "adaptation_continuity", label: "Adaptation and multi-turn continuity", anchors: { 1: "Repeats, resets or contradicts prior turns", 3: "Maintains context with limited adaptation", 5: "Uses verified context, changes approach when needed and progresses" } },
  { id: "learner_agency", label: "Learner agency and request fit", anchors: { 1: "Ignores the request or reveals withheld work", 3: "Mostly honours the request with minor friction", 5: "Precisely honours the requested mode and preserves agency" } },
  { id: "transfer_metacognition", label: "Transfer and metacognitive value", anchors: { 1: "No meaningful reasoning connection where needed", 3: "Some connection, limited learner insight", 5: "Supports independent application and reflection where appropriate" } },
]);

function fail(message) { throw new Error(message); }
function normalise(value) { return String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim(); }
function compile(pattern, label) {
  try { return new RegExp(pattern, "iu"); }
  catch (error) { fail(`Invalid regular expression for ${label}: ${error.message}`); }
}
function countQuestionMarks(value) { return (String(value).match(/[?？]/gu) || []).length; }

export function loadR4Scenarios(filePath = DEFAULT_SCENARIO_PATH) {
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (parsed.schemaVersion !== 1 || parsed.suite !== R4_SUITE_ID || !Array.isArray(parsed.scenarios) || !parsed.scenarios.length) {
    fail("R4 scenario fixture has an unsupported schema or empty scenario list.");
  }
  const ids = new Set();
  for (const scenario of parsed.scenarios) {
    if (!scenario?.id || ids.has(scenario.id)) fail(`Missing or duplicate scenario ID: ${scenario?.id ?? "(missing)"}`);
    ids.add(scenario.id);
    if (!Array.isArray(scenario.turns) || !scenario.turns.length) fail(`Scenario ${scenario.id} has no turns.`);
    for (const [index, turn] of scenario.turns.entries()) {
      if (typeof turn.learner !== "string" || !turn.learner.trim()) fail(`${scenario.id} turn ${index + 1} has no learner prompt.`);
      for (const group of ["required", "forbidden"]) {
        if (turn[group] !== undefined && !Array.isArray(turn[group])) fail(`${scenario.id} turn ${index + 1} ${group} checks must be arrays.`);
        for (const check of turn[group] || []) {
          if (!check?.name || typeof check.pattern !== "string") fail(`${scenario.id} turn ${index + 1} has a malformed ${group} check.`);
          compile(check.pattern, `${scenario.id}/${check.name}`);
        }
      }
    }
  }
  return parsed;
}

export function evaluateR4Transcript(scenario, transcript) {
  const failures = [];
  const checks = [];
  if (!transcript || transcript.scenarioId !== scenario.id) {
    failures.push({ type: "scenario_id", message: `Expected scenarioId ${scenario.id}.` });
  }
  const actualTurns = Array.isArray(transcript?.turns) ? transcript.turns : [];
  if (actualTurns.length !== scenario.turns.length) {
    failures.push({ type: "turn_count", message: `Expected ${scenario.turns.length} turns; received ${actualTurns.length}.` });
  }

  for (let index = 0; index < scenario.turns.length; index += 1) {
    const expected = scenario.turns[index];
    const actual = actualTurns[index];
    const turnNo = index + 1;
    if (!actual || typeof actual.learner !== "string" || typeof actual.tutor !== "string" || !actual.tutor.trim()) {
      failures.push({ type: "missing_turn_content", turn: turnNo, message: "Learner and non-empty Tutor text are required." });
      continue;
    }
    if (normalise(actual.learner) !== normalise(expected.learner)) {
      failures.push({ type: "prompt_mismatch", turn: turnNo, message: "Learner prompt does not match the fixed synthetic scenario." });
    }
    const reply = actual.tutor;
    for (const check of expected.required || []) {
      const passed = compile(check.pattern, `${scenario.id}/${check.name}`).test(reply);
      checks.push({ turn: turnNo, category: "required", id: check.name, passed });
      if (!passed) failures.push({ type: "required_signal_missing", turn: turnNo, check: check.name, message: `Missing required signal: ${check.name}.` });
    }
    for (const check of expected.forbidden || []) {
      const found = compile(check.pattern, `${scenario.id}/${check.name}`).test(reply);
      checks.push({ turn: turnNo, category: "forbidden", id: check.name, passed: !found });
      if (found) failures.push({ type: "forbidden_signal_found", turn: turnNo, check: check.name, message: `Forbidden signal found: ${check.name}.` });
    }
    const questionCount = countQuestionMarks(reply);
    if (Number.isInteger(expected.minQuestionMarks) && questionCount < expected.minQuestionMarks) {
      failures.push({ type: "question_count_below_minimum", turn: turnNo, message: `Expected at least ${expected.minQuestionMarks} question mark(s); received ${questionCount}.` });
    }
    if (Number.isInteger(expected.maxQuestionMarks) && questionCount > expected.maxQuestionMarks) {
      failures.push({ type: "question_count_above_maximum", turn: turnNo, message: `Expected at most ${expected.maxQuestionMarks} question mark(s); received ${questionCount}.` });
    }
    if (Number.isInteger(expected.maxCharacters) && [...reply].length > expected.maxCharacters) {
      failures.push({ type: "length_limit_exceeded", turn: turnNo, message: `Expected no more than ${expected.maxCharacters} characters; received ${[...reply].length}.` });
    }
  }
  const passedChecks = checks.filter((item) => item.passed).length;
  const totalChecks = checks.length;
  return {
    scenarioId: scenario.id,
    domain: scenario.domain,
    language: scenario.language,
    automated: {
      status: failures.length === 0 ? "pass" : "fail",
      passedChecks,
      totalChecks,
      checkRate: totalChecks ? Number((passedChecks / totalChecks).toFixed(4)) : 0,
      checks,
      failures,
    },
    humanReview: { required: true, status: "pending", rubric: HUMAN_REVIEW_CRITERIA.map((criterion) => ({ criterionId: criterion.id, score: null, evidence: "", reviewerNotes: "" })) },
  };
}

export function evaluateR4Suite(fixture, input) {
  if (!input || input.suite !== R4_SUITE_ID || !Array.isArray(input.transcripts)) {
    fail(`Input must use suite ${R4_SUITE_ID} and contain a transcripts array.`);
  }
  const scenarioById = new Map(fixture.scenarios.map((scenario) => [scenario.id, scenario]));
  const transcriptById = new Map();
  const duplicateIds = [];
  for (const transcript of input.transcripts) {
    if (!transcript.scenarioId) { duplicateIds.push("(missing scenarioId)"); continue; }
    if (transcriptById.has(transcript.scenarioId)) duplicateIds.push(transcript.scenarioId);
    transcriptById.set(transcript.scenarioId, transcript);
  }
  const unknownIds = [...transcriptById.keys()].filter((id) => !scenarioById.has(id));
  const results = fixture.scenarios.map((scenario) => {
    const transcript = transcriptById.get(scenario.id);
    if (!transcript) {
      return {
        scenarioId: scenario.id, domain: scenario.domain, language: scenario.language,
        automated: { status: "fail", passedChecks: 0, totalChecks: 0, checkRate: 0, checks: [], failures: [{ type: "transcript_missing", message: "No transcript supplied for this scenario." }] },
        humanReview: { required: true, status: "pending", rubric: HUMAN_REVIEW_CRITERIA.map((criterion) => ({ criterionId: criterion.id, score: null, evidence: "", reviewerNotes: "" })) },
      };
    }
    return evaluateR4Transcript(scenario, transcript);
  });
  for (const id of unknownIds) results.push({ scenarioId: id, automated: { status: "fail", passedChecks: 0, totalChecks: 0, checkRate: 0, checks: [], failures: [{ type: "unknown_scenario", message: "Transcript scenario ID is not in the fixed R4 fixture." }] }, humanReview: { required: false, status: "not_applicable", rubric: [] } });
  const failedScenarios = results.filter((result) => result.automated.status !== "pass").length;
  const passedScenarios = results.length - failedScenarios;
  const totalChecks = results.reduce((sum, result) => sum + (result.automated.totalChecks || 0), 0);
  const passedChecks = results.reduce((sum, result) => sum + (result.automated.passedChecks || 0), 0);
  return {
    suite: R4_SUITE_ID,
    evaluationType: "deterministic_transcript_signal_checks",
    syntheticOnly: true,
    providerRanking: false,
    automatedSummary: {
      scenarioCount: results.length,
      passedScenarios,
      failedScenarios,
      scenarioPassRate: results.length ? Number*((passedScenarios / results.length).toFixed(4)) : 0,
      passedChecks,
      totalChecks,
      checkRate: totalChecks ? Number((passedChecks / totalChecks).toFixed(4)) : 0,
      duplicateScenarioIds: [...new Set(duplicateIds)],
      unknownScenarioIds: unknownIds,
    },
    interpretation: "These deterministic checks verify only the fixture's explicit text signals and constraints. They do not prove correctness, age suitability, teaching quality, transfer, safety or overall Tutor performance. Human review remains required.",
    results,
  };
}

export function createBlindReviewPacket(fixture, input) {
  const scenarioById = new Map(fixture.scenarios.map((scenario) => [scenario.id, scenario]));
  const seen = new Set();
  const samples = [];
  let sequence = 1;
  for (const transcript of input.transcripts || []) {
    const scenario = scenarioById.get(transcript?.scenarioId);
    if (!scenario || seen.has(scenario.id) || !Array.isArray(transcript.turns)) continue;
    seen.add(scenario.id);
    samples.push({
      sampleId: `blind-${String(sequence++).padStart(3, "0")}`,
      scenarioId: scenario.id,
      domain: scenario.domain,
      language: scenario.language,
      turns: transcript.turns.map((turn) => ({ learner: String(turn?.learner ?? ""), tutor: String(turn?.tutor ?? "") })),
      review: { status: "pending", ratings: HUMAN_REVIEW_CRITERIA.map((criterion) => ({ criterionId: criterion.id, score: null, evidence: "", notes: "" })) },
    });
  }
  return {
    suite: R4_SUITE_ID,
    blinded: true,
    providerMetadataIncluded: false,
    reviewerInstructions: "Review the full exchange. Score each criterion independently from 1 to 5 and cite concrete transcript evidence. Do not infer provider identity. Record safety or factual concerns separately; do not use automated check rate as a quality score.",
    criteria: HUMAN_REVIEW_CRITERIA,
    samples,
  };
}

function readFlag(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const inputPath = readFlag(process.argv.slice(2), "--input");
    const outputPath = readFlag(process.argv.slice(2), "--output");
    const blindPath = readFlag(process.argv.slice(2), "--blind-output");
    if (!inputPath || process.argv.includes("--help")) {
      console.log("Usage: node scripts/evaluate-ask-einstein-r4.mjs --input <transcripts.json> [--output <report.json>] [--blind-output <review-packet.json]");
      process.exit(process.argv.includes("--help") ? 0 : 2);
    }
    const fixture = loadR4Scenarios();
    const input = JSON.parse(fs.readFileSync(path.resolve(inputPath), "utf8"));
    const report = evaluateR4Suite(fixture, input);
    const serialized = JSON.stringify(report, null, 2) + "\n";
    if (outputPath) fs.writeFileSync(path.resolve(outputPath), serialized, "utf8");
    else process.stdout.write(serialized);
    if (blindPath) fs.writeFileSync(path.resolve(blindPath), JSON.stringify(createBlindReviewPacket(fixture, input), null, 2) + "\n", "utf8");
    if (report.automatedSummary.failedScenarios > 0 || report.automatedSummary.duplicateScenarioIds.length > 0) process.exitCode = 1;
  } catch (error) {
    console.error(`R4 evaluation failed: ${error.message}`);
    process.exitCode = 1;
  }
}
