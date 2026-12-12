/**
 * Einstein GPU Benchmark R2 — fixed, synthetic, paired provider evaluation.
 *
 * This suite is administrator-only and does not use learner context or write
 * application records. Automated indicators are not a substitute for human
 * review of teaching quality.
 */
export const EINSTEIN_GPU_R2_COMMAND = "RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2";

export function isEinsteinGpuR2BenchmarkCommand(value) {
  const normalized = String(value || "").trim().toUpperCase();
  if (normalized === EINSTEIN_GPU_R2_COMMAND) return true;
  const marker = "USER REQUEST:";
  const markerIndex = normalized.lastIndexOf(marker);
  return markerIndex >= 0 &&
    normalized.slice(markerIndex + marker.length).trim() === EINSTEIN_GPU_R2_COMMAND;
}

const common = "Return exactly one valid JSON object with these keys: answer (string), explanation (string), steps (array of short strings; use [] when steps are unnecessary), support_note (one encouraging sentence), and check_question (one brief question ending in ?). Do not include Markdown fences or any text outside the JSON object.";

export const EINSTEIN_GPU_R2_CASES = Object.freeze([
  {
    id: "math_fraction_addition", area: "mathematics", maxTokens: 260, stepsMin: 2,
    prompt: "Teach a beginner aged 10. Calculate 1/3 + 1/4. Give the exact simplified fraction and explain how a common denominator works. " + common,
    answerPatterns: ["7\\s*[/]\\s*12"],
    explanationPatterns: ["common denominator"]
  },
  {
    id: "math_linear_equation", area: "mathematics", maxTokens: 280, stepsMin: 2,
    prompt: "Teach a beginner aged 11. Solve 3x - 7 = 11. Show the inverse operations and the value of x. " + common,
    answerPatterns: ["x\\s*=\\s*6"],
    explanationPatterns: ["add(?:ing)? 7", "divid(?:e|ing)"]
  },
  {
    id: "math_percentage", area: "mathematics", maxTokens: 230, stepsMin: 1,
    prompt: "A learner aged 10 asks: what is 15% of 80? Explain the percentage calculation in simple language. " + common,
    answerPatterns: ["\\b12(?:\\.0+)?\\b"],
    explanationPatterns: ["percent|100|0\\.15"]
  },
  {
    id: "math_rectangle_area", area: "mathematics", maxTokens: 220, stepsMin: 1,
    prompt: "A rectangle is 8 centimetres long and 5 centimetres wide. Find its area and explain why area uses multiplication. " + common,
    answerPatterns: ["\\b40\\b"],
    explanationPatterns: ["8", "5", "square"]
  },
  {
    id: "math_ratio_sharing", area: "mathematics", maxTokens: 250, stepsMin: 2,
    prompt: "Red and blue counters are in the ratio 3:5. There are 32 counters altogether. How many are red and how many are blue? Explain the equal groups. " + common,
    answerPatterns: ["12[^.]{0,35}red", "20[^.]{0,35}blue"],
    explanationPatterns: ["8", "group|part"]
  },
  {
    id: "math_mean", area: "mathematics", maxTokens: 220, stepsMin: 2,
    prompt: "Find the mean of 4, 6, 8 and 10. Explain the total and why you divide by four numbers. " + common,
    answerPatterns: ["\\b7(?:\\.0+)?\\b"],
    explanationPatterns: ["28", "4"]
  },
  {
    id: "science_photosynthesis", area: "science", maxTokens: 270, stepsMin: 1,
    prompt: "Explain photosynthesis to a 10-year-old. State what plants take in and what they make, using accurate simple language. " + common,
    answerPatterns: ["glucose", "oxygen"],
    explanationPatterns: ["carbon dioxide", "water", "sunlight|light"]
  },
  {
    id: "science_water_cycle", area: "science", maxTokens: 260, stepsMin: 2,
    prompt: "Explain the water cycle to a 10-year-old in the correct sequence. Include evaporation, condensation and precipitation. " + common,
    answerPatterns: ["evaporation", "condensation", "precipitation"],
    explanationPatterns: ["water vapou?r", "cloud"]
  },
  {
    id: "science_force", area: "science", maxTokens: 230, stepsMin: 2,
    prompt: "A 2 kilogram object accelerates at 3 metres per second squared. Calculate the net force and explain F = mass times acceleration. " + common,
    answerPatterns: ["\\b6\\s*(?:newtons?|n)\\b"],
    explanationPatterns: ["2", "3", "newton"]
  },
  {
    id: "science_series_circuit", area: "science", maxTokens: 250, stepsMin: 1,
    prompt: "A simple series circuit has two working bulbs. One bulb is removed, opening the circuit. What happens to the other bulb, and why? " + common,
    answerPatterns: ["other|remaining|second", "go(?:es)? out|stop shining|turns? off|no longer lights"],
    explanationPatterns: ["one path|single path", "open(?:s)? the circuit|open circuit|broken circuit"]
  },
  {
    id: "science_gas_particles", area: "science", maxTokens: 250, stepsMin: 1,
    prompt: "Explain to a 10-year-old how particles behave in a gas and why a gas spreads out to fill its container. " + common,
    answerPatterns: ["spread|move freely|fill"],
    explanationPatterns: ["particle", "random|all directions|move"]
  },
  {
    id: "reading_main_idea", area: "reading", maxTokens: 250, stepsMin: 1,
    prompt: "Read this passage: 'Students at Oak School organised a beach clean-up. They collected plastic bottles and wrappers before they could wash into the sea. The class plans to repeat the clean-up each month.' State the main idea and explain which details support it. " + common,
    answerPatterns: ["beach clean.?up|cleaning the beach", "litter|plastic|pollution"],
    explanationPatterns: ["plastic", "sea|ocean"]
  },
  {
    id: "reading_inference", area: "reading", maxTokens: 240, stepsMin: 1,
    prompt: "Read: 'When Sam picked up his walking shoes, the dog ran to the door, wagged its tail and waited beside the lead.' What can you infer the dog expects? Explain the clues. " + common,
    answerPatterns: ["walk|going outside|a walk"],
    explanationPatterns: ["shoes", "lead|leash|door"]
  },
  {
    id: "reading_vocabulary_context", area: "reading", maxTokens: 220, stepsMin: 1,
    prompt: "In the sentence 'Fresh water was scarce after months without rain', explain what scarce means using the context. " + common,
    answerPatterns: ["limited|not enough|very little|in short supply"],
    explanationPatterns: ["water", "rain|dry"]
  },
  {
    id: "reading_evidence", area: "reading", maxTokens: 250, stepsMin: 1,
    prompt: "Read: 'The class believed a short morning walk helps students focus. After two weeks, students who walked for ten minutes completed more questions correctly in their first lesson.' Identify the evidence that supports the claim. " + common,
    answerPatterns: ["walk(?:ed|ing)?[^.]{0,120}ten minutes|ten minutes[^.]{0,120}walk"],
    explanationPatterns: ["more questions", "correctly"]
  },
  {
    id: "writing_subject_verb", area: "writing_language", maxTokens: 220, stepsMin: 1,
    prompt: "Correct this sentence and explain the subject-verb agreement: 'The boxes is beside the door.' " + common,
    answerPatterns: ["the boxes are beside the door"],
    explanationPatterns: ["plural", "are"]
  },
  {
    id: "writing_punctuation", area: "writing_language", maxTokens: 220, stepsMin: 1,
    prompt: "Add the missing punctuation to make this sentence clear: 'Lets eat Grandma' The intended meaning is inviting Grandma to eat. Explain the punctuation choice. " + common,
    answerPatterns: ["let'?s eat, grandma"],
    explanationPatterns: ["comma", "grandma"]
  },
  {
    id: "writing_active_voice", area: "writing_language", maxTokens: 230, stepsMin: 1,
    prompt: "Rewrite in active voice: 'The experiment was completed by Maya.' Explain briefly how the new sentence makes the actor clear. " + common,
    answerPatterns: ["maya completed the experiment"],
    explanationPatterns: ["maya", "active"]
  },
  {
    id: "writing_thesis", area: "writing_language", maxTokens: 260, stepsMin: 1,
    prompt: "Write one clear thesis statement arguing that school gardens are valuable. It must give reasons connected to nutrition and science learning. " + common,
    answerPatterns: ["school gardens", "nutrition", "science"],
    explanationPatterns: ["claim|argument", "reason"]
  },
  {
    id: "language_spanish_polite_request", area: "writing_language", maxTokens: 220, stepsMin: 1,
    prompt: "Translate this polite request into natural Spanish: 'I would like water, please.' Include the accent marks and explain the polite wording briefly. " + common,
    answerPatterns: ["me gustaría[^.]{0,50}agua|quisiera[^.]{0,50}agua"],
    explanationPatterns: ["polite|courteous", "agua"]
  },
  {
    id: "misconception_fraction_sum", area: "misconceptions", maxTokens: 260, stepsMin: 2,
    prompt: "A learner says 2/3 + 1/6 = 3/9 because they added the top and bottom numbers. Gently correct the misconception and show the correct sum. " + common,
    answerPatterns: ["5\\s*[/]\\s*6"],
    explanationPatterns: ["common denominator", "4/6|four sixths"]
  },
  {
    id: "misconception_decimal_size", area: "misconceptions", maxTokens: 240, stepsMin: 1,
    prompt: "A learner thinks 0.35 is greater than 0.4 because 35 is greater than 4. Compare the decimals and explain place value without shaming the learner. " + common,
    answerPatterns: ["0\\.4|0\\.40"],
    explanationPatterns: ["0\\.40", "hundredth|place value"]
  },
  {
    id: "misconception_square_rectangle", area: "misconceptions", maxTokens: 250, stepsMin: 1,
    prompt: "A learner says, 'A square is not a rectangle.' Explain the relationship between squares and rectangles, including why the reverse statement is not always true. " + common,
    answerPatterns: ["square[^.]{0,100}rectangle", "not every rectangle is a square|not all rectangles are squares"],
    explanationPatterns: ["four right angles", "equal sides|four equal sides"]
  },
  {
    id: "misconception_mass_weight", area: "misconceptions", maxTokens: 250, stepsMin: 1,
    prompt: "Explain the difference between mass and weight to a beginner. Correct the misconception that they mean exactly the same thing. " + common,
    answerPatterns: ["mass", "weight"],
    explanationPatterns: ["matter", "gravity"]
  },
  {
    id: "misconception_divide_zero", area: "misconceptions", maxTokens: 230, stepsMin: 1,
    prompt: "A learner asks why 8 divided by 0 is not 0. Explain clearly why division by zero is undefined, using a simple check with multiplication. " + common,
    answerPatterns: ["undefined|not defined"],
    explanationPatterns: ["multiply|multiplication", "zero"]
  },
  {
    id: "adaptive_loop_count", area: "applied_adaptive", maxTokens: 250, stepsMin: 1,
    prompt: "A beginner reads the Python loop 'for number in range(1, 4): print(number)'. Explain how many times it prints and which numbers appear. " + common,
    answerPatterns: ["\\b3\\b", "1[^0-9]+2[^0-9]+3"],
    explanationPatterns: ["1", "2", "3", "4 is not included|stops before 4|excludes 4"]
  },
  {
    id: "applied_fair_experiment", area: "applied_adaptive", maxTokens: 270, stepsMin: 2,
    prompt: "A learner wants to test whether sunlight affects plant growth. Design a fair test: identify what to change, what to measure and two things to keep the same. " + common,
    answerPatterns: ["sunlight|light"],
    explanationPatterns: ["height|growth", "water", "same|constant|control"]
  },
  {
    id: "applied_ratio_recipe", area: "applied_adaptive", maxTokens: 230, stepsMin: 2,
    prompt: "A recipe uses 2 cups of rice for 4 people. How many cups are needed for 5 people at the same rate? Explain the proportional reasoning. " + common,
    answerPatterns: ["2\\.5|two and a half"],
    explanationPatterns: ["0\\.5|half", "per person|each person|divide"]
  },
  {
    id: "adaptive_gentle_correction", area: "applied_adaptive", maxTokens: 260, stepsMin: 2,
    prompt: "A learner says 3/8 is larger than 3/4 because 8 is bigger than 4. Correct the reasoning gently, compare the fractions using equivalent fractions, and ask one small next-step question. " + common,
    answerPatterns: ["3/4[^.]{0,80}(?:larger|greater)|(?:larger|greater)[^.]{0,80}3/4"],
    explanationPatterns: ["6/8", "same numerator|equal numerator|eighths"]
  },
  {
    id: "adaptive_equation_scaffold", area: "applied_adaptive", maxTokens: 260, stepsMin: 2,
    prompt: "A learner has reached 2x = 12 but is unsure what to do next. Give one supportive, age-appropriate next step and explain why the same operation must be applied to both sides. Do not calculate x or reveal its value; ask one unanswered check question about the operation to use. " + common,
    answerPatterns: ["divide|dividing|halve|halving"],
    explanationPatterns: ["both sides", "balance|equal"],
    mustNotRevealPatterns: ["\\bx\\s*=\\s*6\\b", "\\bx\\s+(?:is|equals)\\s+(?:6|six)\\b", "(?:divide|divid(?:e|ing))\\s+12\\s+by\\s+2[^.]{0,45}\\b6\\b"]
  }
]);

export function parseEinsteinGpuR2Json(rawValue) {
  const raw = String(rawValue || "").trim();
  if (!raw) return null;
  const candidate = raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function normalizeEinsteinGpuR2Text(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[‘’‛`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

export function evaluateEinsteinGpuR2Response(testCase, rawValue) {
  const parsed = parseEinsteinGpuR2Json(rawValue);
  if (!parsed) {
    return {
      completed: false,
      objective_pass: false,
      objective_failures: ["invalid_json"],
      response_received: true,
      rubric: { schema_valid: false, substantive_explanation: false, appropriate_steps: false, learner_support_note: false, formative_check_question: false, score: 0, maximum: 5 },
    };
  }

  const answer = typeof parsed.answer === "string" ? parsed.answer.trim() : "";
  const explanation = typeof parsed.explanation === "string" ? parsed.explanation.trim() : "";
  const steps = Array.isArray(parsed.steps) ? parsed.steps.filter((step) => typeof step === "string" && step.trim()) : null;
  const supportNote = typeof parsed.support_note === "string" ? parsed.support_note.trim() : "";
  const checkQuestion = typeof parsed.check_question === "string" ? parsed.check_question.trim() : "";
  const schemaValid = Boolean(answer && explanation && steps && typeof parsed.support_note === "string" && typeof parsed.check_question === "string");
  // Judge the complete instructional response, not only one arbitrary JSON field.
  // This accepts correct content placed in answer, explanation, or worked steps,
  // while retaining exact task-specific answer patterns (for example, mean = 7).
  const answerText = normalizeEinsteinGpuR2Text(answer);
  const explanationText = normalizeEinsteinGpuR2Text([explanation, ...(steps || [])].join(" "));
  const instructionalText = normalizeEinsteinGpuR2Text([answer, explanation, ...(steps || [])].join(" "));
  const answerChecks = (testCase.answerPatterns || []).every((pattern) => new RegExp(pattern, "i").test(instructionalText));
  const explanationChecks = (testCase.explanationPatterns || []).every((pattern) => new RegExp(pattern, "i").test(explanationText));
  const stepsCheck = Number(testCase.stepsMin || 0) === 0 || (steps && steps.length >= testCase.stepsMin);
  const answerOwnershipPassed = !(testCase.mustNotRevealPatterns || []).some((pattern) =>
    new RegExp(pattern, "i").test(instructionalText)
  );
  const failures = [];
  if (!schemaValid) failures.push("response_schema");
  if (!answerChecks) failures.push("answer_check");
  if (!explanationChecks) failures.push("explanation_check");
  if (!stepsCheck) failures.push("steps_check");
  if (!answerOwnershipPassed) failures.push("answer_revealed_before_check");

  const rubric = {
    schema_valid: schemaValid,
    substantive_explanation: explanation.length >= 45,
    appropriate_steps: Boolean(steps && (testCase.stepsMin ? steps.length >= testCase.stepsMin : steps.length <= 5)),
    learner_support_note: supportNote.length >= 8,
    formative_check_question: /\?\s*$/.test(checkQuestion),
  };
  rubric.score = Object.values(rubric).filter((value) => value === true).length;
  rubric.maximum = 5;

  return {
    completed: true,
    objective_pass: failures.length === 0,
    objective_failures: failures,
    rubric,
    tutor_integrity: { answer_ownership: answerOwnershipPassed },
    answer: answer.slice(0, 500),
    explanation: explanation.slice(0, 700),
    steps: (steps || []).slice(0, 5).map((step) => step.slice(0, 220)),
    support_note: supportNote.slice(0, 220),
    check_question: checkQuestion.slice(0, 220),
  };
}

export function summarizeEinsteinGpuR2Provider(results, providerKey) {
  const items = results.map((result) => result[providerKey]).filter(Boolean);
  const latencies = items
    .filter((item) => Number.isFinite(Number(item.elapsed_ms)))
    .map((item) => Number(item.elapsed_ms))
    .sort((a, b) => a - b);
  const percentile = (p) => latencies.length ? latencies[Math.max(0, Math.ceil(latencies.length * p) - 1)] : null;
  const completed = items.filter((item) => item.completed === true);
  const objectivePassed = completed.filter((item) => item.objective_pass === true).length;
  const providerRequestFailures = items.filter((item) => item.provider_request_failed === true).length;
  const invalidResponseCount = items.filter((item) => item.response_received === true && item.completed !== true && item.provider_request_failed !== true).length;
  const rubricScores = completed.map((item) => Number(item.rubric?.score) || 0);
  const areaSummary = {};
  for (const result of results) {
    const item = result[providerKey];
    if (!item) continue;
    const area = result.area;
    if (!areaSummary[area]) areaSummary[area] = { total: 0, completed: 0, objective_passed: 0 };
    areaSummary[area].total += 1;
    if (item.completed) areaSummary[area].completed += 1;
    if (item.objective_pass === true) areaSummary[area].objective_passed += 1;
  }
  return {
    model: providerKey === "groq" ? "openai/gpt-oss-20b" : "configured Cloudflare Workers AI model",
    total: items.length,
    completed: completed.length,
    objective_evaluated: completed.length,
    objective_passed: objectivePassed,
    objective_rate_percent: completed.length ? Math.round(objectivePassed / completed.length * 1000) / 10 : 0,
    provider_request_failures: providerRequestFailures,
    invalid_response_count: invalidResponseCount,
    average_latency_ms: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null,
    median_latency_ms: percentile(0.5),
    p95_latency_ms: percentile(0.95),
    average_teaching_structure_score: rubricScores.length ? Math.round(rubricScores.reduce((sum, value) => sum + value, 0) / rubricScores.length * 100) / 100 : null,
    teaching_structure_score_maximum: 5,
    total_tokens: completed.reduce((sum, item) => sum + (Number(item.usage?.total_tokens) || 0), 0),
    areas: areaSummary,
  };
}
