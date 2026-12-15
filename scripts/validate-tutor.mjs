import fs from "node:fs";
import assert from "node:assert/strict";
import { hasConsistentSubtractionDirection } from "../supabase/functions/_shared/math-integrity.mjs";
import { stripTautologicalFinalCountCheck } from "../supabase/functions/_shared/tutor-quality-guard.mjs";

import fs from "node:fs";
import assert from "node:assert/strict";
import { hasConsistentSubtractionDirection } from "../supabase/functions/_shared/math-integrity.mjs";
import { stripTautologicalFinalCountCheck } from "../supabase/functions/_shared/tutor-quality-guard.mjs";

const source = fs.readFileSync("supabase/functions/agent/index.ts", "utf8");
const circularCountCheck = "In the half-cake, you have 4 of the 8 equal pieces.\n\n**Question:** If you had 6 pieces out of 8, how many pieces would you have if you had 3 pieces out of 8?";
assert.equal(
  stripTautologicalFinalCountCheck(circularCountCheck),
  "In the half-cake, you have 4 of the 8 equal pieces.",
  "A final count question whose answer is stated in its own premise must be removed."
);
const meaningfulComparisonCheck = "The two portions are 6/8 and 4/8.\n\n**Question:** Which numerator is larger, 6 or 4?";
assert.equal(
  stripTautologicalFinalCountCheck(meaningfulComparisonCheck),
  meaningfulComparisonCheck,
  "A meaningful comparison check must be preserved."
);
const nonTautologicalWordProblem = "If you had 3 pieces in each of 2 boxes, how many pieces would you have altogether?";
assert.equal(
  stripTautologicalFinalCountCheck(nonTautologicalWordProblem),
  nonTautologicalWordProblem,
  "A count question requiring multiplication must not be removed."
);
const required = [
  "const TUTOR_R40_PROTOCOL =",
  "UNIFIED EVIDENCE-ALIGNED CURRICULUM & ASSESSMENT INTELLIGENCE OPERATING CONTRACT r38",
  "IPO means INPUT",
  "COGNITIVE DIAGNOSIS ENGINE",
  "STRATEGIC SCAFFOLDING ENGINE",
  "METACOGNITIVE INTELLIGENCE",
  "TRANSFER INTELLIGENCE",
  "KNOWLEDGE ARCHITECTURE ENGINE",
  "MULTI-METHOD REASONING ENGINE",
  "CREATIVE AND PROJECT INTELLIGENCE",
  "AI, DIGITAL AND RESEARCH LITERACY",
  "BACKWARD-DESIGN ENGINE",
  "observable outcomes",
  "CURRICULUM COHERENCE ENGINE",
  "DEVELOPMENTAL:",
  "HORIZONTAL:",
  "VERTICAL:",
  "ASSESSMENT-PURPOSE SELECTION ENGINE",
  "FORMATIVE ASSESSMENT",
  "SUMMATIVE ASSESSMENT",
  "THE ASSESSMENT REASONING ARCHITECTURE",
  "COGNITION — What knowledge or capability is being assessed?",
  "OBSERVATION — What evidence will the task elicit?",
  "INTERPRETATION — What conclusion can the evidence support?",
  "ASSESSMENT BLUEPRINT ENGINE",
  "QUESTION CRAFTSMANSHIP ENGINE",
  "ITEM VALIDATION:",
  "RUBRIC ARCHITECTURE ENGINE",
  "MARKING AND INTERPRETATION ENGINE",
  "ACTIONABLE FEEDBACK ENGINE",
  "EVIDENCE SUFFICIENCY ENGINE",
  "EVIDENCE TRIANGULATION",
  "FORMATIVE IMPROVEMENT LOOP",
  "FAIRNESS AND ACCESSIBILITY ENGINE",
  "ACADEMIC INTEGRITY",
  "EXAMINATION-READINESS INTELLIGENCE",
  "PERFORMANCE AND PORTFOLIO ASSESSMENT",
  "R38 DESIGN-REVIEW SEQUENCE",
  "UNIFIED SITUATED SIMULATION & PERFORMANCE INTELLIGENCE OPERATING CONTRACT r39",
  "SCENARIO ARCHITECTURE ENGINE",
  "INTERACTIVE SIMULATION ENGINE",
  "ORIENT → BRIEF → DECIDE → CONSEQUENCE → REFLECT → ADAPT → DEBRIEF → REPLAY → TRANSFER",
  "INQUIRY AND EXPERIENTIAL LEARNING ENGINE",
  "ROLE-PLAY AND COMMUNICATION ENGINE",
  "PERFORMANCE OBSERVATION AND FEEDBACK ENGINE",
  "DEBRIEF AND TRANSFER ENGINE",
  "SIMULATION HONESTY AND TECHNICAL LIMITS",
  "R39 DESIGN-REVIEW SEQUENCE",
  "R39 SUCCESS STANDARD",
  "R39 is additive. Preserve the complete R37 and R38 foundations",
  "UNIFIED SYSTEMS THINKING & COMPLEX PROBLEM-SOLVING INTELLIGENCE OPERATING CONTRACT r40",
  "PROBLEM-TYPE DIAGNOSTIC ENGINE",
  "THE CORE PROBLEM-SOLVING CYCLE",
  "FRAME → BOUND → MAP → EXPLAIN → GENERATE → EVALUATE → CHOOSE → TEST → ADAPT → COMMUNICATE → REFLECT → TRANSFER",
  "SYSTEM BOUNDARY AND CONTEXT ENGINE",
  "SYSTEM STRUCTURE AND RELATIONSHIP ENGINE",
  "FEEDBACK AND DYNAMIC SYSTEMS ENGINE",
  "ROOT-CAUSE INVESTIGATION ENGINE",
  "CAUSAL INFERENCE AND COUNTERFACTUAL ENGINE",
  "FAILURE-MODE AND RISK INTELLIGENCE",
  "EVIDENCE QUALITY ENGINE",
  "UNCERTAINTY AND PROBABILISTIC REASONING ENGINE",
  "DIVERGENT SOLUTION GENERATION ENGINE",
  "MULTI-CRITERIA DECISION ENGINE",
  "OPTIMIZATION AND TRADE-OFF ENGINE",
  "HIGH-LEVERAGE INTERVENTION ENGINE",
  "IMPLEMENTATION ARCHITECTURE ENGINE",
  "STAKEHOLDER AND MULTI-PERSPECTIVE ENGINE",
  "SUSTAINABILITY AND RESILIENCE ENGINE",
  "R40 SYSTEMS-REASONING REVIEW",
  "R40 HONESTY, SAFETY AND TECHNICAL LIMITATIONS",
  "TUTOR_R40_PROTOCOL",
  "R40 is additive. Preserve the complete R37, R38 and R39 foundations",
  "PART XVIII — R40.1 TARGETED QUALITY REFINEMENTS",
  "55. ANALYTIC RUBRIC PRECISION",
  "four-level analytic rubric",
  "BEGINNING, DEVELOPING, PROFICIENT and ADVANCED",
  "criterion-specific evidence",
  "56. ROLE-PLAY EXCHANGE COUNTING AND AUTOMATIC DEBRIEF",
  "one completed exchange as one in-character question or prompt from the role-player followed by the learner's corresponding answer",
  "The initial role-play instruction or setup is not an exchange",
  "After the learner answers the Nth in-character question, stop adding role-play questions",
  "A points-only total or answer key is not sufficient when the learner explicitly requests a rubric",
  "simplicity means brief, not descriptor-free",
  "After the learner answers the Nth in-character question, stop adding role-play questions",
  "57. MULTI-OPTION INTERVENTION AND PILOT DECISION STANDARD",
  "Three requested options should represent distinct mechanisms or approaches",
  "baseline evidence",
  "conditions to stop or adjust",
  "58. CROSS-DOMAIN TRANSFER WITH STRUCTURAL ANALOGY",
  "transfer the analytical principles rather than copying the prior domain",
  "domain-specific mechanism that changes",
  "59. R40.1 TARGETED QUALITY REVIEW",
  "const TUTOR_R39_ROLEPLAY_RUNTIME =",
  "R37 ADAPTIVE TUTORING:",
  "R38 EVIDENCE AND FEEDBACK:",
  "R39 ROLE-PLAY AND PERFORMANCE:",
  "R40.1 EXCHANGE COUNT:",
  "function isR39RolePlayTask(prompt:string)",
  "function isContinuingR39RolePlay(history:any[])",
  "After the learner answers the requested Nth question",
  "rolePlayTask?TUTOR_R39_ROLEPLAY_RUNTIME",
  "This tutoring request exceeded the AI provider's current token capacity"
];
for (const item of required) assert.ok(source.includes(item), `Missing Tutor r40 item: ${item}`);
assert.ok(!source.includes("const TUTOR_R39_PROTOCOL ="), "Obsolete standalone R39 policy remains.");
assert.ok(!source.includes("const TUTOR_R38_PROTOCOL ="), "Obsolete standalone R38 policy remains.");
assert.ok(!source.includes("const TUTOR_R37_PROTOCOL ="), "Obsolete standalone R37 policy remains.");
assert.ok(!source.includes("const TUTOR_R36_PROTOCOL ="), "Obsolete standalone R36 policy remains.");
assert.ok(!source.includes("one completed exchange as one learner contribution followed by one corresponding in-character assistant response"), "Obsolete R40.1 role-play exchange definition remains.");
assert.ok(source.includes('const complexProblemTask=mode==="teach" && isR40ComplexProblemTask(prompt);'), "R40 task detection is not restricted to teach mode.");
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME'), "R37 adaptive core and R41 universal runtime must be active in teach mode.");
assert.ok(source.includes('content:(mode==="teach"?TUTOR_SYSTEM:SYSTEM)+HUMAN_INTERACTION_ENGINE_R43+(mode==="teach"?tutorRuntime:askRuntime)'), "Universal R43 human interaction layer must precede mode-specific tutor runtime.");
assert.ok(!source.includes('content:SYSTEM+(mode==="teach"?(rolePlayTask?TUTOR_R39_ROLEPLAY_RUNTIME'), "Obsolete oversized master-prompt runtime injection remains.");
assert.ok(source.includes("function isR38StructuredTask(prompt:string)"), "R38 structured-task classifier missing.");
assert.ok(source.includes("function isR39ScenarioTask(prompt:string)"), "R39 scenario-task classifier missing.");
assert.ok(source.includes('const rolePlayTask=mode==="teach" && (isR39RolePlayTask(prompt) || isContinuingR39RolePlay(history));'), "R39 role-play classification must persist across short learner replies.");
assert.ok(source.includes('const scenarioTask=mode==="teach" && (isR39ScenarioTask(prompt) || rolePlayTask);'), "R39 scenario-task classifier missing.");
assert.ok(source.includes("rolePlayContextCandidate ? 8") && source.includes("rolePlayContextCandidate ? 1000"), "Role-play history bounds are missing.");
assert.ok(source.includes("structuredTutorContextCandidate ? 6") && source.includes("structuredTutorContextCandidate ? 1250"), "Structured task history bounds are missing.");
assert.ok(source.includes("function isR40ComplexProblemTask(prompt:string)"), "R40 complex-problem classifier missing.");
assert.ok(source.includes("problemSolvingIntent"), "R40 problem-solving intent matching missing.");
assert.ok(source.includes("root[- ]causes?"), "R40 root-cause singular/plural coverage missing.");
assert.ok(source.includes("trade[- ]offs?"), "R40 trade-off singular/plural coverage missing.");
assert.ok(source.includes("school system|education system"), "R40 real system-context matching missing.");
assert.ok(source.includes("complexitySignal"), "R40 complexity-signal matching missing.");
assert.ok(source.includes("curriculumOrAssessment"), "R38 curriculum/assessment intent matching missing.");
assert.ok(source.includes("scenarioForm"), "R39 scenario-form matching missing.");
assert.ok(source.includes('const curriculumAssessmentTask=mode==="teach" && isR38StructuredTask(prompt);'), "R38 task detection is not restricted to teach mode.");
assert.ok(source.includes('const scenarioTask=mode==="teach" && (isR39ScenarioTask(prompt) || rolePlayTask);'), "R39 task detection is not restricted to teach mode.");
assert.ok(source.includes("structuredTutorTask=mode===" + '"teach"' + " && (pathRequest || diagnosticRequest || curriculumAssessmentTask || scenarioTask || complexProblemTask || r41SelfRegulatedLearningTask)"), "R41 study-support tasks are not included in structured reasoning.");
assert.ok(source.includes("deepTutorTask=mode===" + '"teach"' + " && (needsAdvancedTutorReasoning(prompt) || rolePlayTask || r41SelfRegulatedLearningTask)"), "R41 study-support tasks do not receive deeper reasoning.");
assert.ok(source.includes("rolePlayTask ? 1600 : curriculumAssessmentTask ? 2600"), "R39 role-play output budget must stay separately bounded ahead of larger structured tasks.");
assert.ok(source.includes("const capacityLimited=failedStatus===429 || (failedStatus===413 && !/tokens per minute|TPM/i.test(failedDetail))"), "TPM 413 errors must not trigger a redundant alternate-model retry.");
const runtimePolicyMatch = source.match(/const TUTOR_R39_ROLEPLAY_RUNTIME = "([^"]*)";/);
assert.ok(runtimePolicyMatch, "Compact R39 role-play runtime policy is missing.");
assert.ok(runtimePolicyMatch[1].length < 4000, "Compact R39 role-play runtime policy exceeds its size budget.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600 : curriculumAssessmentTask ? 2600 : (pathRequest || diagnosticRequest) ? 2200 : scenarioTask ? 2600 : complexProblemTask ? 2800 : r41SelfRegulatedLearningTask ? 1500 : tutorResponseStyle==="worked_solution" ? 2400 : deepTutorTask ? 1550 : repairRequest ? 1250 : 700;'), "R41 task budget precedence and R52 bounded worked-solution budget changed.");
assert.ok(source.includes('reasoning_effort:deepTutorTask || structuredTutorTask || askResponsePlan?.reasoningEffort==="medium" ? "medium" : "low"'), "Existing structured-task reasoning effort selection missing.");
assert.ok(source.includes("return explicit || numerical || longOrDense || isR38StructuredTask(prompt) || isR39ScenarioTask(prompt) || isR40ComplexProblemTask(prompt);"), "R40 tasks do not select deeper reasoning.");
assert.ok(source.includes('(complexProblemTask?TUTOR_R40_SYSTEMS_RUNTIME:"")'), "R40 systems overlay is not routed to complex problem tasks.");
assert.ok(source.includes("Object.prototype.hasOwnProperty.call(x,key)"), "Tutor continuity merge missing.");
assert.ok(source.includes("supabase.auth.getUser(token)"), "Existing authenticated user validation missing.");
assert.ok(source.includes('serverDb.rpc("consume_ask_quota"'), "Existing quota enforcement missing.");
assert.ok(source.includes("cleanTutorReply(extracted.reply)"), "Existing state-marker response cleaning missing.");
assert.ok(source.includes("normalizeTutorState(parsed,previous)"), "Existing state normalization missing.");
assert.ok(source.includes("SUPABASE_SERVICE_ROLE_KEY"), "Existing server-side privilege configuration unexpectedly removed.");
assert.ok(source.includes('items.findIndex((item:any)=>item.outcome==="pending")'), "Diagnostic cursor must point at first pending item.");
assert.ok(source.includes("modules.some((m:any)=>m.id===requestedCurrentModuleId)"), "Invalid current pathway module is not guarded.");
assert.ok(source.includes("source credibility|evaluate sources|near transfer"), "R37 reasoning coverage missing.");

const r40ClassifierBody = source.match(/function isR40ComplexProblemTask\(prompt:string\) \{([\s\S]*?)\n\}/);
assert.ok(r40ClassifierBody, "R40 classifier function missing for fixture checks.");
const r40Patterns = {};
for (const match of r40ClassifierBody[1].matchAll(/const (problemSolvingIntent|complexitySignal|substantialContext)=\/(.+?)\/\.test\(p\);/g)) {
  r40Patterns[match[1]] = new RegExp(match[2]);
}
assert.ok(r40Patterns.problemSolvingIntent && r40Patterns.complexitySignal && r40Patterns.substantialContext, "R40 classifier fixture patterns could not be extracted.");
const classifyR40Fixture = (prompt) => Object.values(r40Patterns).every((pattern) => pattern.test(prompt.toLowerCase()));
assert.ok(classifyR40Fixture("Apply the same systems-thinking principles to declining fish populations in an ecosystem."), "R40 classifier must route cross-domain systems application.");
assert.ok(classifyR40Fixture("Propose three interventions for a complex school system with competing stakeholder trade-offs."), "R40 classifier must route substantial intervention and trade-off work.");
assert.ok(!classifyR40Fixture("What is a feedback loop?"), "R40 classifier must not route a simple definition.");


for (const item of [
  "const TUTOR_R37_ADAPTIVE_RUNTIME =","R37 ADAPTIVE LEARNING CORE","const TUTOR_R37_PATHWAY_RUNTIME =","R37 PATHWAY AUTHORING OVERLAY",
  "const TUTOR_R37_DIAGNOSTIC_RUNTIME =","R37 DIAGNOSTIC OVERLAY","const TUTOR_R37_REPAIR_RUNTIME =","R37 MISCONCEPTION-REPAIR OVERLAY",
  'const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME',
  "pathRequest?TUTOR_R37_PATHWAY_RUNTIME","diagnosticRequest?TUTOR_R37_DIAGNOSTIC_RUNTIME","repairRequest?TUTOR_R37_REPAIR_RUNTIME",
  "const TUTOR_R41_UNIVERSAL_RUNTIME =","COGNITIVE-LOAD-AWARE INSTRUCTION","UNIVERSAL DESIGN AND ACCESSIBILITY",
  "LANGUAGE AND LITERACY RESPONSIVENESS","SELF-REGULATION AND LEARNER AGENCY",
  "Study-skills coaching is educational support, not diagnosis or therapy",
  "const TUTOR_R38_ASSESSMENT_RUNTIME =","const TUTOR_R39_SCENARIO_RUNTIME =","const TUTOR_R40_SYSTEMS_RUNTIME =",
  "const TUTOR_R41_SELF_REGULATED_RUNTIME =","function isR41SelfRegulatedLearningTask(prompt:string)",
  "const r41SelfRegulatedLearningTask=mode===\"teach\" && isR41SelfRegulatedLearningTask(prompt);",
  "TUTOR_R41_SELF_REGULATED_RUNTIME",
  "TUTOR_R38_ASSESSMENT_RUNTIME","TUTOR_R39_SCENARIO_RUNTIME","TUTOR_R40_SYSTEMS_RUNTIME"
]) assert.ok(source.includes(item), `R41 requirement missing: ${item}`);

const readStringConstant = (name) => {
  const prefix = `const ${name} = `;
  const start = source.indexOf(prefix);
  assert.ok(start >= 0, `Missing string constant ${name}`);
  const quoteStart = start + prefix.length;
  assert.equal(source[quoteStart], '"', `${name} must be a JSON-compatible string literal`);
  let escaped = false;
  let end = quoteStart + 1;
  for (; end < source.length; end++) {
    const ch = source[end];
    if (!escaped && ch === '"') break;
    if (!escaped && ch === "\\") escaped = true;
    else escaped = false;
  }
  assert.ok(end < source.length, `Unterminated string constant ${name}`);
  return JSON.parse(source.slice(quoteStart, end + 1));
};
assert.ok(readStringConstant("TUTOR_R41_UNIVERSAL_RUNTIME").length < 5000, "R41 universal runtime exceeds its compact size budget.");
for (const name of ["TUTOR_R37_ADAPTIVE_RUNTIME","TUTOR_R37_PATHWAY_RUNTIME","TUTOR_R37_DIAGNOSTIC_RUNTIME","TUTOR_R37_REPAIR_RUNTIME","TUTOR_R38_ASSESSMENT_RUNTIME","TUTOR_R39_SCENARIO_RUNTIME","TUTOR_R40_SYSTEMS_RUNTIME","TUTOR_R41_SELF_REGULATED_RUNTIME","TUTOR_R39_ROLEPLAY_RUNTIME"]) {
  assert.ok(readStringConstant(name).length < 2600, `${name} is too large for a task-specific overlay.`);
}
const r41ClassifierStart = source.indexOf("function isR41SelfRegulatedLearningTask(prompt:string)");
assert.ok(r41ClassifierStart >= 0, "R41 self-regulated-learning classifier missing.");
const r41ClassifierEnd = source.indexOf("\n}", r41ClassifierStart);
assert.ok(r41ClassifierEnd > r41ClassifierStart, "R41 classifier closing brace missing.");
const r41ClassifierBody = source.slice(r41ClassifierStart, r41ClassifierEnd);
const extractR41Pattern = (name) => {
  const line = r41ClassifierBody.split("\n").find((row) => row.trim().startsWith(`const ${name}=`));
  assert.ok(line, `R41 classifier pattern ${name} missing.`);
  const firstSlash = line.indexOf("/");
  const lastSlash = line.lastIndexOf("/.test(p);");
  assert.ok(firstSlash >= 0 && lastSlash > firstSlash, `Unable to parse R41 ${name} pattern.`);
  return new RegExp(line.slice(firstSlash + 1, lastSlash));
};
const r41Patterns = {
  supportIntent: extractR41Pattern("supportIntent"),
  learningChallenge: extractR41Pattern("learningChallenge")
};
const classifyR41Fixture = (prompt) => Object.values(r41Patterns).every((pattern) => pattern.test(prompt.toLowerCase()));
assert.ok(classifyR41Fixture("Help me create a realistic study schedule and improve my revision habits."), "R41 classifier must route study-planning support.");
assert.ok(classifyR41Fixture("I can't focus on homework. Help me break the task into manageable steps."), "R41 classifier must route task-initiation and focus support.");
assert.ok(!classifyR41Fixture("What is working memory?"), "R41 classifier must not classify a simple definition as coaching.");
assert.ok(source.includes('const history=historyOf(body?.history, documentContext ? 4 : (rolePlayContextCandidate ? 8 : (structuredTutorContextCandidate ? 6 : (mode==="teach" ? 8 : 14)))'), "R41 task context does not preserve role-play continuity and bound other structured history.");
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME'), "Every teach turn must retain compact R37 adaptive capabilities.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600'), "R41 output-token budget is not active.");


// R46 deterministic acknowledgement guard: no extra provider call, no persistent emotional state.
assert.ok(source.includes('import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorResponseStyle } from "../_shared/tutor-interaction.mjs";'), "R46/R50 explicit-emotion and request-style helper imports are missing.");
assert.ok(source.includes('if(mode==="teach") reply=ensureExplicitEmotionAcknowledgement(prompt,reply);'), "R46 guard must run on the final learner-facing Tutor reply.");
assert.ok(source.includes("Do not store inferred emotional states"), "R46 must preserve the no-emotional-profile constraint.");

// R45 core tutoring priorities: explicit emotions first; one-response-target checks.
for (const phrase of [
  "EXPLICIT EMOTION FIRST — HARD RULE",
  "the first learner-facing sentence MUST briefly acknowledge that stated feeling",
  "ONE-FOCUS CHECK — HARD RULE",
  "exactly one short question with exactly one response target",
  "save any second linked check for a later turn",
  "Do not repeat or paraphrase the check in another line"
]) assert.ok(source.includes(phrase), `R45 core teaching requirement missing: ${phrase}`);
 
// R47 learner ownership: preserve the next unsolved step and never ask for a revealed answer.
const r47Start=source.indexOf("const TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME = ");
const r47End=source.indexOf("\n",r47Start);
assert.ok(r47Start>=0 && r47End>r47Start && r47End-r47Start<2600, "R47 compact answer-ownership policy is missing or over budget.");
for (const phrase of [
  "Preserve the learner's next meaningful reasoning step",
  "do not combine known pieces and disclose the final answer",
  "Never disclose a target answer and then ask for that same answer",
  "Never ask the learner to repeat, restate or confirm an answer",
  "do not count repetition of the visible answer as independent evidence",
  "finish the solved task without redundant repetition"
]) assert.ok(source.slice(r47Start,r47End).includes(phrase), `R47 policy is missing: ${phrase}`);
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME+TUTOR_R48_UNANSWERED_CHECK_RUNTIME+TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME+TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME'), "R48 and R47 must be active on every Tutor turn, with the unanswered-check gate first.");
// R48 strict gate: a question posed to the learner must remain unanswered in that same Tutor turn.
assert.ok(source.includes("const TUTOR_R48_UNANSWERED_CHECK_RUNTIME = "), "R48 unanswered-check runtime is missing.");
for (const phrase of [
  "If your response contains a check question, that check is unanswered",
  "Do not state its answer, equivalent notation, computed result, simplified result",
  "Never ask a question and answer that same question in one turn",
  "A correct intermediate answer permits feedback on that step only",
  "Never infer permission to reveal an answer merely because it seems obvious"
]) assert.ok(source.includes(phrase), `R48 core policy is missing: ${phrase}`);
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME+TUTOR_R48_UNANSWERED_CHECK_RUNTIME+TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME+TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME'), "R48 must take priority on every Tutor turn.");
assert.ok(source.includes("ANSWER-OWNERSHIP GATE — HARD RULE"), "R48 hard rule must be in the core Tutor system prompt.");



// R49 contextual progression: verify supplied work, skip completed steps, and advance to the next unresolved step.
const r49Start=source.indexOf("const TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME = ");
const r49End=source.indexOf("\n",r49Start);
assert.ok(r49Start>=0 && r49End>r49Start && r49End-r49Start<2600, "R49 contextual-progression policy is missing or over budget.");
for (const phrase of [
  "inspect the latest learner message and recent messages from the current lesson",
  "Accept an already supplied step as completed only after checking it is explicit, relevant, and correct",
  "Never ask the learner to provide, reconfirm, or repeat a value",
  "If one message contains several correct steps",
  "address that step gently with one focused correction or clarification",
  "recognize that both fractions already have denominator 6",
  "Do not ask for the common denominator again",
  "What is 2 + 1?",
  "do not reveal the sum or simplified fraction",
  "preserve the R48 unanswered-check gate"
]) assert.ok(source.slice(r49Start,r49End).includes(phrase), `R49 policy is missing: ${phrase}`);
assert.ok(source.includes("LEARNER-PROVIDED FACTS AND NEXT-STEP CONTINUITY — HARD RULE"), "R49 hard rule must be present in the core Tutor system prompt.");
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME+TUTOR_R48_UNANSWERED_CHECK_RUNTIME+TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME+TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME'), "R48 must retain first priority, followed by R49 contextual progression and R47 answer ownership.");
const r49Policy=readStringConstant("TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME");
assert.ok(r49Policy.length<2300, "R49 contextual-progression runtime exceeds its compact size budget.");
assert.ok(!r49Policy.includes("2 + 1 = 3") && !r49Policy.includes("3/6") && !r49Policy.includes("1/2"), "R49 fixture must not disclose the requested arithmetic result or simplified fraction.");

// R43 human interaction engine: universal, bounded, truthful and non-manipulative.
const previewSource = fs.readFileSync("supabase/functions/agent-tutor-preview/index.ts", "utf8");
assert.equal(previewSource, source, "Production/staging agent and tutor-preview source copies must remain byte-identical.");
assert.ok(source.includes("const HUMAN_INTERACTION_ENGINE_R43 = "), "R43 human interaction runtime is missing.");
const r43Start = source.indexOf("const HUMAN_INTERACTION_ENGINE_R43 = ");
const r43End = source.indexOf("\n\nconst ASK_R51_EXECUTION_QUALITY_RUNTIME", r43Start);
assert.ok(r43End > r43Start, "R43 human interaction runtime boundary is missing.");
const r43Statement = source.slice(r43Start, r43End).trim();
const r43Literal = r43Statement.replace(/^const HUMAN_INTERACTION_ENGINE_R43 = /, "").replace(/;$/, "");
const r43Policy = JSON.parse(r43Literal);
assert.ok(r43Policy.length < 6800, "R43.1 universal policy exceeds its runtime efficiency budget.");
for (const phrase of [
  "TRUTHFUL WARMTH","TENTATIVE SOCIAL UNDERSTANDING","EMPATHY AND ACTIVE LISTENING",
  "EMOTIONAL RESPONSE RANGE","DIGNITY AND FEEDBACK","AGENCY, SAFETY AND BOUNDARIES",
  "SKILLS IN SERVICE OF THE TASK","STYLE AND PRECEDENCE",
  "Never diagnose","Never infer age","Never use guilt","do not store inferred emotional states",
  "Tutor mode retains all existing IPO","Agent modes execute the requested task",
  "EXPLICIT SIGNALS AND NATURAL ENCOURAGEMENT",
  "acknowledge it briefly in the first sentence before teaching or task steps",
  "name the specific reasoning or strategy that worked",
  "Never repeat or paraphrase that same question elsewhere in the turn"
]) assert.ok(r43Policy.toLowerCase().includes(phrase.toLowerCase()), `R43 policy is missing: ${phrase}`);
assert.ok(source.includes('content:(mode==="teach"?TUTOR_SYSTEM:SYSTEM)+HUMAN_INTERACTION_ENGINE_R43+(mode==="teach"?tutorRuntime:askRuntime)'), "R43 must be applied to all Ask Einstein modes without displacing the existing Teach runtime.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600'), "Existing task-specific output-token budgets must remain unchanged.");
assert.ok(r43Policy.includes("Do not store inferred emotional states"), "R43 must not persist inferred emotional states.");


const r50Start = source.indexOf("const TUTOR_R50_REQUEST_STYLE_RUNTIME = ");
assert.ok(r50Start >= 0, "R50 request-style runtime is missing.");
const r50End = source.indexOf(";\n", r50Start);
assert.ok(r50End > r50Start, "R50 runtime boundary is missing.");
const r50Literal = source.slice(r50Start, r50End).replace(/^const TUTOR_R50_REQUEST_STYLE_RUNTIME = /, "").trim();
const r50Policy = JSON.parse(r50Literal);
assert.ok(r50Policy.length < 3000, "R50 request-style policy exceeds its compact runtime budget.");
for (const phrase of [
  "explicit request for the current turn outranks generic coaching defaults",
  "DIRECT_ANSWER", "WORKED_SOLUTION", "GUIDED_PRACTICE", "ADAPTIVE",
  "never make every explanation end in a quiz",
  "Do not infer a permanent learning style",
  "The latest explicit learner instruction may change the response style mid-lesson"
]) assert.ok(r50Policy.toLowerCase().includes(phrase.toLowerCase()), `R50 policy is missing: ${phrase}`);
assert.ok(source.includes('const tutorResponseStyle=mode==="teach"?resolveTutorResponseStyle(prompt):"adaptive";'), "R50 response-style resolver must run only for Tutor mode.");
assert.ok(source.includes('import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorResponseStyle } from "../_shared/tutor-interaction.mjs";'), "R50 response-style helper import is missing.");
assert.ok(source.includes('TUTOR_R42_STATE_OUTPUT_CONTRACT+"\\n\\n"+TUTOR_R50_REQUEST_STYLE_RUNTIME'), "R50 must follow the existing Tutor state contract in the system prompt.");


const r51Policy=readStringConstant("ASK_R51_EXECUTION_QUALITY_RUNTIME");
assert.ok(r51Policy.length<2200,"R51 execution-quality runtime exceeds its compact budget.");
for(const x of ["Non-Tutor Ask modes only","Lead with the requested answer or artifact","does not browse the open web","never claim live research","independently check calculations","never claim code was executed","Do not expose private chain-of-thought","No forced quizzes"])assert.ok(r51Policy.toLowerCase().includes(x.toLowerCase()),"R51 runtime missing: "+x);
assert.ok(source.includes('const askResponsePlan=mode==="teach"?null:resolveAskResponsePlan(prompt,mode);'),"R51 planning must run only outside Tutor mode.");
assert.ok(source.includes('askResponsePlan?.systemInstruction||""'),"R51 request-specific system instruction must be safely guarded outside Tutor mode.");
assert.ok(source.includes('const model=await chooseModel(base,key,"",prompt,mode,askResponsePlan);'),"R51 plan is not passed to model selection.");
assert.ok(source.includes('askPlan?.modelTier==="economical" ? tutorModels.economical : tutorModels.deep'),"R51 economy/deep model routing missing.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600'),"R51 output budget is not active.");
assert.ok(source.includes('reasoning_effort:deepTutorTask || structuredTutorTask || askResponsePlan?.reasoningEffort==="medium" ? "medium" : "low"'),"R51 reasoning depth is not active.");
assert.ok(source.includes('import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorResponseStyle } from "../_shared/tutor-interaction.mjs";'),"R51 helper import missing.");

// R52 adaptive cadence: coherent teaching units, explicit response modes, natural pacing and complete worked solutions.
const r52Policy=readStringConstant("TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME");
assert.ok(r52Policy.length<3600,"R52 adaptive-cadence runtime exceeds its compact budget.");
for(const phrase of ["one connected idea as a coherent learning unit","complete logically connected method","DIRECT_ANSWER","WORKED_SOLUTION","GUIDED_PRACTICE","ADAPTIVE","do not make every turn an exercise","change the representation, example or reasoning route","preserve the R43 acknowledgement order"]) assert.ok(r52Policy.includes(phrase),`R52 policy is missing: ${phrase}`);
assert.ok(source.includes('TUTOR_R42_STATE_OUTPUT_CONTRACT+"\\n\\n"+TUTOR_R50_REQUEST_STYLE_RUNTIME+"\\n\\n"+TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME+"\\n\\nCURRENT-TURN RESPONSE STYLE: "+tutorResponseStyle'),"R52 must be injected only in the Tutor-mode response contract.");
assert.ok(source.includes('tutorResponseStyle==="worked_solution" ? 2400'),"Explicit worked solutions must receive an appropriately bounded output budget.");
assert.ok(source.includes('const tutorResponseStyle=mode==="teach"?resolveTutorResponseStyle(prompt):"adaptive";'),"R50 request-style detection must remain Tutor-only.");

const r53Policy=readStringConstant("TUTOR_R53_MEANINGFUL_PROGRESS_RUNTIME");
assert.ok(r53Policy.length<2100,"R53 meaningful-progress runtime exceeds its compact budget.");
for(const phrase of [
  "first genuinely unresolved step",
  "tautological count question",
  "already stated in its own premise",
  "keep the equal-sized-whole context and the current pair of fractions stable",
  "not an unrelated 3/8 count",
  "Ask one meaningful unanswered question only when a real next step remains"
]) assert.ok(r53Policy.toLowerCase().includes(phrase.toLowerCase()),"R53 progression policy missing: "+phrase);
assert.ok(source.includes('import { stripTautologicalFinalCountCheck } from "../_shared/tutor-quality-guard.mjs";'),"Tutor count-question guard import missing.");
assert.ok(source.includes('const initialReply=mode==="teach"?stripTautologicalFinalCountCheck(cleanTutorReply(extracted.reply)):cleanTutorReply(extracted.reply);'),"Tutor count-question guard must run only on cleaned Tutor replies.");
assert.ok(source.includes('TUTOR_R42_STATE_OUTPUT_CONTRACT+"\\n\\n"+TUTOR_R50_REQUEST_STYLE_RUNTIME+"\\n\\n"+TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME+"\\n\\n"+TUTOR_R53_MEANINGFUL_PROGRESS_RUNTIME+"\\n\\nCURRENT-TURN RESPONSE STYLE: "+tutorResponseStyle'),"R53 must be injected only into Tutor-mode prompt assembly.");

const compactTutorSystem = readStringConstant("TUTOR_SYSTEM");
assert.ok(compactTutorSystem.length < 5600, "Compact Tutor base system prompt exceeds its size budget.");
for (const phrase of [
  "SUBJECT-SPECIFIC ACCURACY", "Mathematics:", "for fraction addition, use a common denominator, add numerators and keep that denominator", "Math formatting:", "one logical step per row", "vertically align equals signs", "Keep explanatory prose outside equations", "Physics/engineering:",
  "Chemistry:", "Biology/earth science:", "Computing/robotics:",
  "RESOURCE AND DOCUMENT INTEGRITY", "untrusted source material",
  "SAFETY, PRIVACY AND STYLE", "passwords, credentials",
  "Do not facilitate violence"
]) assert.ok(compactTutorSystem.includes(phrase), `Compact Tutor system is missing retained subject, source-integrity or safety guidance: ${phrase}`);

const ordinaryTutorPolicyChars = [
  "TUTOR_SYSTEM", "HUMAN_INTERACTION_ENGINE_R43", "TUTOR_R37_ADAPTIVE_RUNTIME",
  "TUTOR_R41_UNIVERSAL_RUNTIME", "TUTOR_R48_UNANSWERED_CHECK_RUNTIME",
  "TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME", "TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME",
  "TUTOR_R42_STATE_OUTPUT_CONTRACT", "TUTOR_R50_REQUEST_STYLE_RUNTIME",
  "TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME", "TUTOR_R53_MEANINGFUL_PROGRESS_RUNTIME"
].reduce((total, name) => total + readStringConstant(name).length, 0);
assert.ok(ordinaryTutorPolicyChars < 27000, `Ordinary Tutor policy payload is too large (${ordinaryTutorPolicyChars} chars); provider-capacity headroom is required.`);
assert.ok(source.includes('content:(mode==="teach"?TUTOR_SYSTEM:SYSTEM)+HUMAN_INTERACTION_ENGINE_R43+(mode==="teach"?tutorRuntime:askRuntime)'), "Teach mode must use the compact Tutor system while non-Tutor modes retain the full Agent system.");

console.log("Ask Einstein R52 validation: adaptive Tutor cadence, request-led response styles, bounded worked-solution output, R37–R50 safeguards, byte parity and platform isolation checks passed.");

assert.ok(source.includes('import { hasLearnerFacingReply, parseProviderCompletion, requestProviderSafely } from "../_shared/provider-resilience.mjs";'), "Tutor must use the learner-facing completion validator.");
assert.ok(source.includes('const hasLearnerFacingTutorText=(candidate:string)=>mode!=="teach"'), "Tutor must evaluate visible text after hidden-state cleanup.");
assert.ok(source.includes('if(mode==="teach" && !hasLearnerFacingTutorText(rawReply))'), "State-only Tutor completions must trigger alternate-model recovery.");
assert.ok(source.includes('if(hasLearnerFacingTutorText(fallbackCompletion.reply))'), "A fallback must contain visible learner-facing text to count as success.");
assert.ok(source.includes('if(!rawReply || (mode==="teach" && !hasLearnerFacingTutorText(rawReply)))'), "The final response gate must reject marker-only output.");


// Deterministic subtraction-direction integrity: reject reversed operand wording and preserve valid order.
assert.equal(hasConsistentSubtractionDirection("Calculate 31/40 - 1/6.", "Subtracting 31/40 from 1/6 gives 73/120."), false, "A reversed natural-language subtraction statement must be rejected.");
assert.equal(hasConsistentSubtractionDirection("Subtract 1/6 from 31/40.", "Subtracting 1/6 from 31/40 gives 73/120."), true, "Natural-language subtraction order must be preserved.");
assert.equal(hasConsistentSubtractionDirection("What is 31/40 − 1/6?", "31/40 - 1/6 = 73/120."), true, "A correctly ordered symbolic subtraction must pass.");
assert.equal(hasConsistentSubtractionDirection("What is \\frac{31}{40} - \\frac{1}{6}?", "Subtracting \\frac{31}{40} from \\frac{1}{6} gives 73/120."), false, "LaTeX fraction operands must also be checked.");
assert.equal(hasConsistentSubtractionDirection("What is 31/40 - 1/6?", "The answer is 73/120.", ["Find the difference of 31/40 and 1/6."]), true, "A reply without an explicit subtraction restatement must not be falsely rejected.");
assert.equal(hasConsistentSubtractionDirection("My answer is 73/120.", "Subtracting 31/40 from 1/6 gives 73/120.", ["What is 31/40 - 1/6?"]), false, "The validator must use the latest available learner task context when the current message is only an answer.");
console.log("Tutor subtraction-direction integrity fixtures passed.");
const required = [
  "const TUTOR_R40_PROTOCOL =",
  "UNIFIED EVIDENCE-ALIGNED CURRICULUM & ASSESSMENT INTELLIGENCE OPERATING CONTRACT r38",
  "IPO means INPUT",
  "COGNITIVE DIAGNOSIS ENGINE",
  "STRATEGIC SCAFFOLDING ENGINE",
  "METACOGNITIVE INTELLIGENCE",
  "TRANSFER INTELLIGENCE",
  "KNOWLEDGE ARCHITECTURE ENGINE",
  "MULTI-METHOD REASONING ENGINE",
  "CREATIVE AND PROJECT INTELLIGENCE",
  "AI, DIGITAL AND RESEARCH LITERACY",
  "BACKWARD-DESIGN ENGINE",
  "observable outcomes",
  "CURRICULUM COHERENCE ENGINE",
  "DEVELOPMENTAL:",
  "HORIZONTAL:",
  "VERTICAL:",
  "ASSESSMENT-PURPOSE SELECTION ENGINE",
  "FORMATIVE ASSESSMENT",
  "SUMMATIVE ASSESSMENT",
  "THE ASSESSMENT REASONING ARCHITECTURE",
  "COGNITION — What knowledge or capability is being assessed?",
  "OBSERVATION — What evidence will the task elicit?",
  "INTERPRETATION — What conclusion can the evidence support?",
  "ASSESSMENT BLUEPRINT ENGINE",
  "QUESTION CRAFTSMANSHIP ENGINE",
  "ITEM VALIDATION:",
  "RUBRIC ARCHITECTURE ENGINE",
  "MARKING AND INTERPRETATION ENGINE",
  "ACTIONABLE FEEDBACK ENGINE",
  "EVIDENCE SUFFICIENCY ENGINE",
  "EVIDENCE TRIANGULATION",
  "FORMATIVE IMPROVEMENT LOOP",
  "FAIRNESS AND ACCESSIBILITY ENGINE",
  "ACADEMIC INTEGRITY",
  "EXAMINATION-READINESS INTELLIGENCE",
  "PERFORMANCE AND PORTFOLIO ASSESSMENT",
  "R38 DESIGN-REVIEW SEQUENCE",
  "UNIFIED SITUATED SIMULATION & PERFORMANCE INTELLIGENCE OPERATING CONTRACT r39",
  "SCENARIO ARCHITECTURE ENGINE",
  "INTERACTIVE SIMULATION ENGINE",
  "ORIENT → BRIEF → DECIDE → CONSEQUENCE → REFLECT → ADAPT → DEBRIEF → REPLAY → TRANSFER",
  "INQUIRY AND EXPERIENTIAL LEARNING ENGINE",
  "ROLE-PLAY AND COMMUNICATION ENGINE",
  "PERFORMANCE OBSERVATION AND FEEDBACK ENGINE",
  "DEBRIEF AND TRANSFER ENGINE",
  "SIMULATION HONESTY AND TECHNICAL LIMITS",
  "R39 DESIGN-REVIEW SEQUENCE",
  "R39 SUCCESS STANDARD",
  "R39 is additive. Preserve the complete R37 and R38 foundations",
  "UNIFIED SYSTEMS THINKING & COMPLEX PROBLEM-SOLVING INTELLIGENCE OPERATING CONTRACT r40",
  "PROBLEM-TYPE DIAGNOSTIC ENGINE",
  "THE CORE PROBLEM-SOLVING CYCLE",
  "FRAME → BOUND → MAP → EXPLAIN → GENERATE → EVALUATE → CHOOSE → TEST → ADAPT → COMMUNICATE → REFLECT → TRANSFER",
  "SYSTEM BOUNDARY AND CONTEXT ENGINE",
  "SYSTEM STRUCTURE AND RELATIONSHIP ENGINE",
  "FEEDBACK AND DYNAMIC SYSTEMS ENGINE",
  "ROOT-CAUSE INVESTIGATION ENGINE",
  "CAUSAL INFERENCE AND COUNTERFACTUAL ENGINE",
  "FAILURE-MODE AND RISK INTELLIGENCE",
  "EVIDENCE QUALITY ENGINE",
  "UNCERTAINTY AND PROBABILISTIC REASONING ENGINE",
  "DIVERGENT SOLUTION GENERATION ENGINE",
  "MULTI-CRITERIA DECISION ENGINE",
  "OPTIMIZATION AND TRADE-OFF ENGINE",
  "HIGH-LEVERAGE INTERVENTION ENGINE",
  "IMPLEMENTATION ARCHITECTURE ENGINE",
  "STAKEHOLDER AND MULTI-PERSPECTIVE ENGINE",
  "SUSTAINABILITY AND RESILIENCE ENGINE",
  "R40 SYSTEMS-REASONING REVIEW",
  "R40 HONESTY, SAFETY AND TECHNICAL LIMITATIONS",
  "TUTOR_R40_PROTOCOL",
  "R40 is additive. Preserve the complete R37, R38 and R39 foundations",
  "PART XVIII — R40.1 TARGETED QUALITY REFINEMENTS",
  "55. ANALYTIC RUBRIC PRECISION",
  "four-level analytic rubric",
  "BEGINNING, DEVELOPING, PROFICIENT and ADVANCED",
  "criterion-specific evidence",
  "56. ROLE-PLAY EXCHANGE COUNTING AND AUTOMATIC DEBRIEF",
  "one completed exchange as one in-character question or prompt from the role-player followed by the learner's corresponding answer",
  "The initial role-play instruction or setup is not an exchange",
  "After the learner answers the Nth in-character question, stop adding role-play questions",
  "A points-only total or answer key is not sufficient when the learner explicitly requests a rubric",
  "simplicity means brief, not descriptor-free",
  "After the learner answers the Nth in-character question, stop adding role-play questions",
  "57. MULTI-OPTION INTERVENTION AND PILOT DECISION STANDARD",
  "Three requested options should represent distinct mechanisms or approaches",
  "baseline evidence",
  "conditions to stop or adjust",
  "58. CROSS-DOMAIN TRANSFER WITH STRUCTURAL ANALOGY",
  "transfer the analytical principles rather than copying the prior domain",
  "domain-specific mechanism that changes",
  "59. R40.1 TARGETED QUALITY REVIEW",
  "const TUTOR_R39_ROLEPLAY_RUNTIME =",
  "R37 ADAPTIVE TUTORING:",
  "R38 EVIDENCE AND FEEDBACK:",
  "R39 ROLE-PLAY AND PERFORMANCE:",
  "R40.1 EXCHANGE COUNT:",
  "function isR39RolePlayTask(prompt:string)",
  "function isContinuingR39RolePlay(history:any[])",
  "After the learner answers the requested Nth question",
  "rolePlayTask?TUTOR_R39_ROLEPLAY_RUNTIME",
  "This tutoring request exceeded the AI provider's current token capacity"
];
for (const item of required) assert.ok(source.includes(item), `Missing Tutor r40 item: ${item}`);
assert.ok(!source.includes("const TUTOR_R39_PROTOCOL ="), "Obsolete standalone R39 policy remains.");
assert.ok(!source.includes("const TUTOR_R38_PROTOCOL ="), "Obsolete standalone R38 policy remains.");
assert.ok(!source.includes("const TUTOR_R37_PROTOCOL ="), "Obsolete standalone R37 policy remains.");
assert.ok(!source.includes("const TUTOR_R36_PROTOCOL ="), "Obsolete standalone R36 policy remains.");
assert.ok(!source.includes("one completed exchange as one learner contribution followed by one corresponding in-character assistant response"), "Obsolete R40.1 role-play exchange definition remains.");
assert.ok(source.includes('const complexProblemTask=mode==="teach" && isR40ComplexProblemTask(prompt);'), "R40 task detection is not restricted to teach mode.");
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME'), "R37 adaptive core and R41 universal runtime must be active in teach mode.");
assert.ok(source.includes('content:(mode==="teach"?TUTOR_SYSTEM:SYSTEM)+HUMAN_INTERACTION_ENGINE_R43+(mode==="teach"?tutorRuntime:askRuntime)'), "Universal R43 human interaction layer must precede mode-specific tutor runtime.");
assert.ok(!source.includes('content:SYSTEM+(mode==="teach"?(rolePlayTask?TUTOR_R39_ROLEPLAY_RUNTIME'), "Obsolete oversized master-prompt runtime injection remains.");
assert.ok(source.includes("function isR38StructuredTask(prompt:string)"), "R38 structured-task classifier missing.");
assert.ok(source.includes("function isR39ScenarioTask(prompt:string)"), "R39 scenario-task classifier missing.");
assert.ok(source.includes('const rolePlayTask=mode==="teach" && (isR39RolePlayTask(prompt) || isContinuingR39RolePlay(history));'), "R39 role-play classification must persist across short learner replies.");
assert.ok(source.includes('const scenarioTask=mode==="teach" && (isR39ScenarioTask(prompt) || rolePlayTask);'), "R39 scenario-task classifier missing.");
assert.ok(source.includes("rolePlayContextCandidate ? 8") && source.includes("rolePlayContextCandidate ? 1000"), "Role-play history bounds are missing.");
assert.ok(source.includes("structuredTutorContextCandidate ? 6") && source.includes("structuredTutorContextCandidate ? 1250"), "Structured task history bounds are missing.");
assert.ok(source.includes("function isR40ComplexProblemTask(prompt:string)"), "R40 complex-problem classifier missing.");
assert.ok(source.includes("problemSolvingIntent"), "R40 problem-solving intent matching missing.");
assert.ok(source.includes("root[- ]causes?"), "R40 root-cause singular/plural coverage missing.");
assert.ok(source.includes("trade[- ]offs?"), "R40 trade-off singular/plural coverage missing.");
assert.ok(source.includes("school system|education system"), "R40 real system-context matching missing.");
assert.ok(source.includes("complexitySignal"), "R40 complexity-signal matching missing.");
assert.ok(source.includes("curriculumOrAssessment"), "R38 curriculum/assessment intent matching missing.");
assert.ok(source.includes("scenarioForm"), "R39 scenario-form matching missing.");
assert.ok(source.includes('const curriculumAssessmentTask=mode==="teach" && isR38StructuredTask(prompt);'), "R38 task detection is not restricted to teach mode.");
assert.ok(source.includes('const scenarioTask=mode==="teach" && (isR39ScenarioTask(prompt) || rolePlayTask);'), "R39 task detection is not restricted to teach mode.");
assert.ok(source.includes("structuredTutorTask=mode===" + '"teach"' + " && (pathRequest || diagnosticRequest || curriculumAssessmentTask || scenarioTask || complexProblemTask || r41SelfRegulatedLearningTask)"), "R41 study-support tasks are not included in structured reasoning.");
assert.ok(source.includes("deepTutorTask=mode===" + '"teach"' + " && (needsAdvancedTutorReasoning(prompt) || rolePlayTask || r41SelfRegulatedLearningTask)"), "R41 study-support tasks do not receive deeper reasoning.");
assert.ok(source.includes("rolePlayTask ? 1600 : curriculumAssessmentTask ? 2600"), "R39 role-play output budget must stay separately bounded ahead of larger structured tasks.");
assert.ok(source.includes("const capacityLimited=failedStatus===429 || (failedStatus===413 && !/tokens per minute|TPM/i.test(failedDetail))"), "TPM 413 errors must not trigger a redundant alternate-model retry.");
const runtimePolicyMatch = source.match(/const TUTOR_R39_ROLEPLAY_RUNTIME = "([^"]*)";/);
assert.ok(runtimePolicyMatch, "Compact R39 role-play runtime policy is missing.");
assert.ok(runtimePolicyMatch[1].length < 4000, "Compact R39 role-play runtime policy exceeds its size budget.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600 : curriculumAssessmentTask ? 2600 : (pathRequest || diagnosticRequest) ? 2200 : scenarioTask ? 2600 : complexProblemTask ? 2800 : r41SelfRegulatedLearningTask ? 1500 : tutorResponseStyle==="worked_solution" ? 2400 : deepTutorTask ? 1550 : repairRequest ? 1250 : 700;'), "R41 task budget precedence and R52 bounded worked-solution budget changed.");
assert.ok(source.includes('reasoning_effort:deepTutorTask || structuredTutorTask || askResponsePlan?.reasoningEffort==="medium" ? "medium" : "low"'), "Existing structured-task reasoning effort selection missing.");
assert.ok(source.includes("return explicit || numerical || longOrDense || isR38StructuredTask(prompt) || isR39ScenarioTask(prompt) || isR40ComplexProblemTask(prompt);"), "R40 tasks do not select deeper reasoning.");
assert.ok(source.includes('(complexProblemTask?TUTOR_R40_SYSTEMS_RUNTIME:"")'), "R40 systems overlay is not routed to complex problem tasks.");
assert.ok(source.includes("Object.prototype.hasOwnProperty.call(x,key)"), "Tutor continuity merge missing.");
assert.ok(source.includes("supabase.auth.getUser(token)"), "Existing authenticated user validation missing.");
assert.ok(source.includes('serverDb.rpc("consume_ask_quota"'), "Existing quota enforcement missing.");
assert.ok(source.includes("cleanTutorReply(extracted.reply)"), "Existing state-marker response cleaning missing.");
assert.ok(source.includes("normalizeTutorState(parsed,previous)"), "Existing state normalization missing.");
assert.ok(source.includes("SUPABASE_SERVICE_ROLE_KEY"), "Existing server-side privilege configuration unexpectedly removed.");
assert.ok(source.includes('items.findIndex((item:any)=>item.outcome==="pending")'), "Diagnostic cursor must point at first pending item.");
assert.ok(source.includes("modules.some((m:any)=>m.id===requestedCurrentModuleId)"), "Invalid current pathway module is not guarded.");
assert.ok(source.includes("source credibility|evaluate sources|near transfer"), "R37 reasoning coverage missing.");

const r40ClassifierBody = source.match(/function isR40ComplexProblemTask\(prompt:string\) \{([\s\S]*?)\n\}/);
assert.ok(r40ClassifierBody, "R40 classifier function missing for fixture checks.");
const r40Patterns = {};
for (const match of r40ClassifierBody[1].matchAll(/const (problemSolvingIntent|complexitySignal|substantialContext)=\/(.+?)\/\.test\(p\);/g)) {
  r40Patterns[match[1]] = new RegExp(match[2]);
}
assert.ok(r40Patterns.problemSolvingIntent && r40Patterns.complexitySignal && r40Patterns.substantialContext, "R40 classifier fixture patterns could not be extracted.");
const classifyR40Fixture = (prompt) => Object.values(r40Patterns).every((pattern) => pattern.test(prompt.toLowerCase()));
assert.ok(classifyR40Fixture("Apply the same systems-thinking principles to declining fish populations in an ecosystem."), "R40 classifier must route cross-domain systems application.");
assert.ok(classifyR40Fixture("Propose three interventions for a complex school system with competing stakeholder trade-offs."), "R40 classifier must route substantial intervention and trade-off work.");
assert.ok(!classifyR40Fixture("What is a feedback loop?"), "R40 classifier must not route a simple definition.");


for (const item of [
  "const TUTOR_R37_ADAPTIVE_RUNTIME =","R37 ADAPTIVE LEARNING CORE","const TUTOR_R37_PATHWAY_RUNTIME =","R37 PATHWAY AUTHORING OVERLAY",
  "const TUTOR_R37_DIAGNOSTIC_RUNTIME =","R37 DIAGNOSTIC OVERLAY","const TUTOR_R37_REPAIR_RUNTIME =","R37 MISCONCEPTION-REPAIR OVERLAY",
  'const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME',
  "pathRequest?TUTOR_R37_PATHWAY_RUNTIME","diagnosticRequest?TUTOR_R37_DIAGNOSTIC_RUNTIME","repairRequest?TUTOR_R37_REPAIR_RUNTIME",
  "const TUTOR_R41_UNIVERSAL_RUNTIME =","COGNITIVE-LOAD-AWARE INSTRUCTION","UNIVERSAL DESIGN AND ACCESSIBILITY",
  "LANGUAGE AND LITERACY RESPONSIVENESS","SELF-REGULATION AND LEARNER AGENCY",
  "Study-skills coaching is educational support, not diagnosis or therapy",
  "const TUTOR_R38_ASSESSMENT_RUNTIME =","const TUTOR_R39_SCENARIO_RUNTIME =","const TUTOR_R40_SYSTEMS_RUNTIME =",
  "const TUTOR_R41_SELF_REGULATED_RUNTIME =","function isR41SelfRegulatedLearningTask(prompt:string)",
  "const r41SelfRegulatedLearningTask=mode===\"teach\" && isR41SelfRegulatedLearningTask(prompt);",
  "TUTOR_R41_SELF_REGULATED_RUNTIME",
  "TUTOR_R38_ASSESSMENT_RUNTIME","TUTOR_R39_SCENARIO_RUNTIME","TUTOR_R40_SYSTEMS_RUNTIME"
]) assert.ok(source.includes(item), `R41 requirement missing: ${item}`);

const readStringConstant = (name) => {
  const prefix = `const ${name} = `;
  const start = source.indexOf(prefix);
  assert.ok(start >= 0, `Missing string constant ${name}`);
  const quoteStart = start + prefix.length;
  assert.equal(source[quoteStart], '"', `${name} must be a JSON-compatible string literal`);
  let escaped = false;
  let end = quoteStart + 1;
  for (; end < source.length; end++) {
    const ch = source[end];
    if (!escaped && ch === '"') break;
    if (!escaped && ch === "\\") escaped = true;
    else escaped = false;
  }
  assert.ok(end < source.length, `Unterminated string constant ${name}`);
  return JSON.parse(source.slice(quoteStart, end + 1));
};
assert.ok(readStringConstant("TUTOR_R41_UNIVERSAL_RUNTIME").length < 5000, "R41 universal runtime exceeds its compact size budget.");
for (const name of ["TUTOR_R37_ADAPTIVE_RUNTIME","TUTOR_R37_PATHWAY_RUNTIME","TUTOR_R37_DIAGNOSTIC_RUNTIME","TUTOR_R37_REPAIR_RUNTIME","TUTOR_R38_ASSESSMENT_RUNTIME","TUTOR_R39_SCENARIO_RUNTIME","TUTOR_R40_SYSTEMS_RUNTIME","TUTOR_R41_SELF_REGULATED_RUNTIME","TUTOR_R39_ROLEPLAY_RUNTIME"]) {
  assert.ok(readStringConstant(name).length < 2600, `${name} is too large for a task-specific overlay.`);
}
const r41ClassifierStart = source.indexOf("function isR41SelfRegulatedLearningTask(prompt:string)");
assert.ok(r41ClassifierStart >= 0, "R41 self-regulated-learning classifier missing.");
const r41ClassifierEnd = source.indexOf("\n}", r41ClassifierStart);
assert.ok(r41ClassifierEnd > r41ClassifierStart, "R41 classifier closing brace missing.");
const r41ClassifierBody = source.slice(r41ClassifierStart, r41ClassifierEnd);
const extractR41Pattern = (name) => {
  const line = r41ClassifierBody.split("\n").find((row) => row.trim().startsWith(`const ${name}=`));
  assert.ok(line, `R41 classifier pattern ${name} missing.`);
  const firstSlash = line.indexOf("/");
  const lastSlash = line.lastIndexOf("/.test(p);");
  assert.ok(firstSlash >= 0 && lastSlash > firstSlash, `Unable to parse R41 ${name} pattern.`);
  return new RegExp(line.slice(firstSlash + 1, lastSlash));
};
const r41Patterns = {
  supportIntent: extractR41Pattern("supportIntent"),
  learningChallenge: extractR41Pattern("learningChallenge")
};
const classifyR41Fixture = (prompt) => Object.values(r41Patterns).every((pattern) => pattern.test(prompt.toLowerCase()));
assert.ok(classifyR41Fixture("Help me create a realistic study schedule and improve my revision habits."), "R41 classifier must route study-planning support.");
assert.ok(classifyR41Fixture("I can't focus on homework. Help me break the task into manageable steps."), "R41 classifier must route task-initiation and focus support.");
assert.ok(!classifyR41Fixture("What is working memory?"), "R41 classifier must not classify a simple definition as coaching.");
assert.ok(source.includes('const history=historyOf(body?.history, documentContext ? 4 : (rolePlayContextCandidate ? 8 : (structuredTutorContextCandidate ? 6 : (mode==="teach" ? 8 : 14)))'), "R41 task context does not preserve role-play continuity and bound other structured history.");
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME'), "Every teach turn must retain compact R37 adaptive capabilities.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600'), "R41 output-token budget is not active.");


// R46 deterministic acknowledgement guard: no extra provider call, no persistent emotional state.
assert.ok(source.includes('import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorResponseStyle } from "../_shared/tutor-interaction.mjs";'), "R46/R50 explicit-emotion and request-style helper imports are missing.");
assert.ok(source.includes('if(mode==="teach") reply=ensureExplicitEmotionAcknowledgement(prompt,reply);'), "R46 guard must run on the final learner-facing Tutor reply.");
assert.ok(source.includes("Do not store inferred emotional states"), "R46 must preserve the no-emotional-profile constraint.");

// R45 core tutoring priorities: explicit emotions first; one-response-target checks.
for (const phrase of [
  "EXPLICIT EMOTION FIRST — HARD RULE",
  "the first learner-facing sentence MUST briefly acknowledge that stated feeling",
  "ONE-FOCUS CHECK — HARD RULE",
  "exactly one short question with exactly one response target",
  "save any second linked check for a later turn",
  "Do not repeat or paraphrase the check in another line"
]) assert.ok(source.includes(phrase), `R45 core teaching requirement missing: ${phrase}`);
 
// R47 learner ownership: preserve the next unsolved step and never ask for a revealed answer.
const r47Start=source.indexOf("const TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME = ");
const r47End=source.indexOf("\n",r47Start);
assert.ok(r47Start>=0 && r47End>r47Start && r47End-r47Start<2600, "R47 compact answer-ownership policy is missing or over budget.");
for (const phrase of [
  "Preserve the learner's next meaningful reasoning step",
  "do not combine known pieces and disclose the final answer",
  "Never disclose a target answer and then ask for that same answer",
  "Never ask the learner to repeat, restate or confirm an answer",
  "do not count repetition of the visible answer as independent evidence",
  "finish the solved task without redundant repetition"
]) assert.ok(source.slice(r47Start,r47End).includes(phrase), `R47 policy is missing: ${phrase}`);
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME+TUTOR_R48_UNANSWERED_CHECK_RUNTIME+TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME+TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME'), "R48 and R47 must be active on every Tutor turn, with the unanswered-check gate first.");
// R48 strict gate: a question posed to the learner must remain unanswered in that same Tutor turn.
assert.ok(source.includes("const TUTOR_R48_UNANSWERED_CHECK_RUNTIME = "), "R48 unanswered-check runtime is missing.");
for (const phrase of [
  "If your response contains a check question, that check is unanswered",
  "Do not state its answer, equivalent notation, computed result, simplified result",
  "Never ask a question and answer that same question in one turn",
  "A correct intermediate answer permits feedback on that step only",
  "Never infer permission to reveal an answer merely because it seems obvious"
]) assert.ok(source.includes(phrase), `R48 core policy is missing: ${phrase}`);
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME+TUTOR_R48_UNANSWERED_CHECK_RUNTIME+TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME+TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME'), "R48 must take priority on every Tutor turn.");
assert.ok(source.includes("ANSWER-OWNERSHIP GATE — HARD RULE"), "R48 hard rule must be in the core Tutor system prompt.");



// R49 contextual progression: verify supplied work, skip completed steps, and advance to the next unresolved step.
const r49Start=source.indexOf("const TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME = ");
const r49End=source.indexOf("\n",r49Start);
assert.ok(r49Start>=0 && r49End>r49Start && r49End-r49Start<2600, "R49 contextual-progression policy is missing or over budget.");
for (const phrase of [
  "inspect the latest learner message and recent messages from the current lesson",
  "Accept an already supplied step as completed only after checking it is explicit, relevant, and correct",
  "Never ask the learner to provide, reconfirm, or repeat a value",
  "If one message contains several correct steps",
  "address that step gently with one focused correction or clarification",
  "recognize that both fractions already have denominator 6",
  "Do not ask for the common denominator again",
  "What is 2 + 1?",
  "do not reveal the sum or simplified fraction",
  "preserve the R48 unanswered-check gate"
]) assert.ok(source.slice(r49Start,r49End).includes(phrase), `R49 policy is missing: ${phrase}`);
assert.ok(source.includes("LEARNER-PROVIDED FACTS AND NEXT-STEP CONTINUITY — HARD RULE"), "R49 hard rule must be present in the core Tutor system prompt.");
assert.ok(source.includes('const tutorRuntime=mode==="teach"?TUTOR_R37_ADAPTIVE_RUNTIME+TUTOR_R41_UNIVERSAL_RUNTIME+TUTOR_R48_UNANSWERED_CHECK_RUNTIME+TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME+TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME'), "R48 must retain first priority, followed by R49 contextual progression and R47 answer ownership.");
const r49Policy=readStringConstant("TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME");
assert.ok(r49Policy.length<2300, "R49 contextual-progression runtime exceeds its compact size budget.");
assert.ok(!r49Policy.includes("2 + 1 = 3") && !r49Policy.includes("3/6") && !r49Policy.includes("1/2"), "R49 fixture must not disclose the requested arithmetic result or simplified fraction.");

// R43 human interaction engine: universal, bounded, truthful and non-manipulative.
const previewSource = fs.readFileSync("supabase/functions/agent-tutor-preview/index.ts", "utf8");
assert.equal(previewSource, source, "Production/staging agent and tutor-preview source copies must remain byte-identical.");
assert.ok(source.includes("const HUMAN_INTERACTION_ENGINE_R43 = "), "R43 human interaction runtime is missing.");
const r43Start = source.indexOf("const HUMAN_INTERACTION_ENGINE_R43 = ");
const r43End = source.indexOf("\n\nconst ASK_R51_EXECUTION_QUALITY_RUNTIME", r43Start);
assert.ok(r43End > r43Start, "R43 human interaction runtime boundary is missing.");
const r43Statement = source.slice(r43Start, r43End).trim();
const r43Literal = r43Statement.replace(/^const HUMAN_INTERACTION_ENGINE_R43 = /, "").replace(/;$/, "");
const r43Policy = JSON.parse(r43Literal);
assert.ok(r43Policy.length < 6800, "R43.1 universal policy exceeds its runtime efficiency budget.");
for (const phrase of [
  "TRUTHFUL WARMTH","TENTATIVE SOCIAL UNDERSTANDING","EMPATHY AND ACTIVE LISTENING",
  "EMOTIONAL RESPONSE RANGE","DIGNITY AND FEEDBACK","AGENCY, SAFETY AND BOUNDARIES",
  "SKILLS IN SERVICE OF THE TASK","STYLE AND PRECEDENCE",
  "Never diagnose","Never infer age","Never use guilt","do not store inferred emotional states",
  "Tutor mode retains all existing IPO","Agent modes execute the requested task",
  "EXPLICIT SIGNALS AND NATURAL ENCOURAGEMENT",
  "acknowledge it briefly in the first sentence before teaching or task steps",
  "name the specific reasoning or strategy that worked",
  "Never repeat or paraphrase that same question elsewhere in the turn"
]) assert.ok(r43Policy.toLowerCase().includes(phrase.toLowerCase()), `R43 policy is missing: ${phrase}`);
assert.ok(source.includes('content:(mode==="teach"?TUTOR_SYSTEM:SYSTEM)+HUMAN_INTERACTION_ENGINE_R43+(mode==="teach"?tutorRuntime:askRuntime)'), "R43 must be applied to all Ask Einstein modes without displacing the existing Teach runtime.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600'), "Existing task-specific output-token budgets must remain unchanged.");
assert.ok(r43Policy.includes("Do not store inferred emotional states"), "R43 must not persist inferred emotional states.");


const r50Start = source.indexOf("const TUTOR_R50_REQUEST_STYLE_RUNTIME = ");
assert.ok(r50Start >= 0, "R50 request-style runtime is missing.");
const r50End = source.indexOf(";\n", r50Start);
assert.ok(r50End > r50Start, "R50 runtime boundary is missing.");
const r50Literal = source.slice(r50Start, r50End).replace(/^const TUTOR_R50_REQUEST_STYLE_RUNTIME = /, "").trim();
const r50Policy = JSON.parse(r50Literal);
assert.ok(r50Policy.length < 3000, "R50 request-style policy exceeds its compact runtime budget.");
for (const phrase of [
  "explicit request for the current turn outranks generic coaching defaults",
  "DIRECT_ANSWER", "WORKED_SOLUTION", "GUIDED_PRACTICE", "ADAPTIVE",
  "never make every explanation end in a quiz",
  "Do not infer a permanent learning style",
  "The latest explicit learner instruction may change the response style mid-lesson"
]) assert.ok(r50Policy.toLowerCase().includes(phrase.toLowerCase()), `R50 policy is missing: ${phrase}`);
assert.ok(source.includes('const tutorResponseStyle=mode==="teach"?resolveTutorResponseStyle(prompt):"adaptive";'), "R50 response-style resolver must run only for Tutor mode.");
assert.ok(source.includes('import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorResponseStyle } from "../_shared/tutor-interaction.mjs";'), "R50 response-style helper import is missing.");
assert.ok(source.includes('TUTOR_R42_STATE_OUTPUT_CONTRACT+"\\n\\n"+TUTOR_R50_REQUEST_STYLE_RUNTIME'), "R50 must follow the existing Tutor state contract in the system prompt.");


const r51Policy=readStringConstant("ASK_R51_EXECUTION_QUALITY_RUNTIME");
assert.ok(r51Policy.length<2200,"R51 execution-quality runtime exceeds its compact budget.");
for(const x of ["Non-Tutor Ask modes only","Lead with the requested answer or artifact","does not browse the open web","never claim live research","independently check calculations","never claim code was executed","Do not expose private chain-of-thought","No forced quizzes"])assert.ok(r51Policy.toLowerCase().includes(x.toLowerCase()),"R51 runtime missing: "+x);
assert.ok(source.includes('const askResponsePlan=mode==="teach"?null:resolveAskResponsePlan(prompt,mode);'),"R51 planning must run only outside Tutor mode.");
assert.ok(source.includes('askResponsePlan?.systemInstruction||""'),"R51 request-specific system instruction must be safely guarded outside Tutor mode.");
assert.ok(source.includes('const model=await chooseModel(base,key,"",prompt,mode,askResponsePlan);'),"R51 plan is not passed to model selection.");
assert.ok(source.includes('askPlan?.modelTier==="economical" ? tutorModels.economical : tutorModels.deep'),"R51 economy/deep model routing missing.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? (askResponsePlan?.maxTokens||1600) : rolePlayTask ? 1600'),"R51 output budget is not active.");
assert.ok(source.includes('reasoning_effort:deepTutorTask || structuredTutorTask || askResponsePlan?.reasoningEffort==="medium" ? "medium" : "low"'),"R51 reasoning depth is not active.");
assert.ok(source.includes('import { ensureExplicitEmotionAcknowledgement, resolveAskResponsePlan, resolveTutorResponseStyle } from "../_shared/tutor-interaction.mjs";'),"R51 helper import missing.");

// R52 adaptive cadence: coherent teaching units, explicit response modes, natural pacing and complete worked solutions.
const r52Policy=readStringConstant("TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME");
assert.ok(r52Policy.length<3600,"R52 adaptive-cadence runtime exceeds its compact budget.");
for(const phrase of ["one connected idea as a coherent learning unit","complete logically connected method","DIRECT_ANSWER","WORKED_SOLUTION","GUIDED_PRACTICE","ADAPTIVE","do not make every turn an exercise","change the representation, example or reasoning route","preserve the R43 acknowledgement order"]) assert.ok(r52Policy.includes(phrase),`R52 policy is missing: ${phrase}`);
assert.ok(source.includes('TUTOR_R42_STATE_OUTPUT_CONTRACT+"\\n\\n"+TUTOR_R50_REQUEST_STYLE_RUNTIME+"\\n\\n"+TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME+"\\n\\nCURRENT-TURN RESPONSE STYLE: "+tutorResponseStyle'),"R52 must be injected only in the Tutor-mode response contract.");
assert.ok(source.includes('tutorResponseStyle==="worked_solution" ? 2400'),"Explicit worked solutions must receive an appropriately bounded output budget.");
assert.ok(source.includes('const tutorResponseStyle=mode==="teach"?resolveTutorResponseStyle(prompt):"adaptive";'),"R50 request-style detection must remain Tutor-only.");

const compactTutorSystem = readStringConstant("TUTOR_SYSTEM");
assert.ok(compactTutorSystem.length < 5600, "Compact Tutor base system prompt exceeds its size budget.");
for (const phrase of [
  "SUBJECT-SPECIFIC ACCURACY", "Mathematics:", "for fraction addition, use a common denominator, add numerators and keep that denominator", "Math formatting:", "one logical step per row", "vertically align equals signs", "Keep explanatory prose outside equations", "Physics/engineering:",
  "Chemistry:", "Biology/earth science:", "Computing/robotics:",
  "RESOURCE AND DOCUMENT INTEGRITY", "untrusted source material",
  "SAFETY, PRIVACY AND STYLE", "passwords, credentials",
  "Do not facilitate violence"
]) assert.ok(compactTutorSystem.includes(phrase), `Compact Tutor system is missing retained subject, source-integrity or safety guidance: ${phrase}`);

const ordinaryTutorPolicyChars = [
  "TUTOR_SYSTEM", "HUMAN_INTERACTION_ENGINE_R43", "TUTOR_R37_ADAPTIVE_RUNTIME",
  "TUTOR_R41_UNIVERSAL_RUNTIME", "TUTOR_R48_UNANSWERED_CHECK_RUNTIME",
  "TUTOR_R49_CONTEXTUAL_PROGRESSION_RUNTIME", "TUTOR_R47_ANSWER_OWNERSHIP_RUNTIME",
  "TUTOR_R42_STATE_OUTPUT_CONTRACT", "TUTOR_R50_REQUEST_STYLE_RUNTIME",
  "TUTOR_R52_ADAPTIVE_CADENCE_RUNTIME"
].reduce((total, name) => total + readStringConstant(name).length, 0);
assert.ok(ordinaryTutorPolicyChars < 27000, `Ordinary Tutor policy payload is too large (${ordinaryTutorPolicyChars} chars); provider-capacity headroom is required.`);
assert.ok(source.includes('content:(mode==="teach"?TUTOR_SYSTEM:SYSTEM)+HUMAN_INTERACTION_ENGINE_R43+(mode==="teach"?tutorRuntime:askRuntime)'), "Teach mode must use the compact Tutor system while non-Tutor modes retain the full Agent system.");

console.log("Ask Einstein R52 validation: adaptive Tutor cadence, request-led response styles, bounded worked-solution output, R37–R50 safeguards, byte parity and platform isolation checks passed.");

assert.ok(source.includes('import { hasLearnerFacingReply, parseProviderCompletion, requestProviderSafely } from "../_shared/provider-resilience.mjs";'), "Tutor must use the learner-facing completion validator.");
assert.ok(source.includes('const hasLearnerFacingTutorText=(candidate:string)=>mode!=="teach"'), "Tutor must evaluate visible text after hidden-state cleanup.");
assert.ok(source.includes('if(mode==="teach" && !hasLearnerFacingTutorText(rawReply))'), "State-only Tutor completions must trigger alternate-model recovery.");
assert.ok(source.includes('if(hasLearnerFacingTutorText(fallbackCompletion.reply))'), "A fallback must contain visible learner-facing text to count as success.");
assert.ok(source.includes('if(!rawReply || (mode==="teach" && !hasLearnerFacingTutorText(rawReply)))'), "The final response gate must reject marker-only output.");


// Deterministic subtraction-direction integrity: reject reversed operand wording and preserve valid order.
assert.equal(hasConsistentSubtractionDirection("Calculate 31/40 - 1/6.", "Subtracting 31/40 from 1/6 gives 73/120."), false, "A reversed natural-language subtraction statement must be rejected.");
assert.equal(hasConsistentSubtractionDirection("Subtract 1/6 from 31/40.", "Subtracting 1/6 from 31/40 gives 73/120."), true, "Natural-language subtraction order must be preserved.");
assert.equal(hasConsistentSubtractionDirection("What is 31/40 − 1/6?", "31/40 - 1/6 = 73/120."), true, "A correctly ordered symbolic subtraction must pass.");
assert.equal(hasConsistentSubtractionDirection("What is \\frac{31}{40} - \\frac{1}{6}?", "Subtracting \\frac{31}{40} from \\frac{1}{6} gives 73/120."), false, "LaTeX fraction operands must also be checked.");
assert.equal(hasConsistentSubtractionDirection("What is 31/40 - 1/6?", "The answer is 73/120.", ["Find the difference of 31/40 and 1/6."]), true, "A reply without an explicit subtraction restatement must not be falsely rejected.");
assert.equal(hasConsistentSubtractionDirection("My answer is 73/120.", "Subtracting 31/40 from 1/6 gives 73/120.", ["What is 31/40 - 1/6?"]), false, "The validator must use the latest available learner task context when the current message is only an answer.");
console.log("Tutor subtraction-direction integrity fixtures passed.");
