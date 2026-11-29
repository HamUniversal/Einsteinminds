import fs from "node:fs";
import assert from "node:assert/strict";

const source = fs.readFileSync("supabase/functions/agent/index.ts", "utf8");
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
assert.ok(source.includes('complexProblemTask?TUTOR_R40_PROTOCOL:TUTOR_R40_PROTOCOL.split("'), "R40 protocol is not selected conditionally for substantial tasks.");
assert.ok(source.includes('const complexProblemTask=mode==="teach" && isR40ComplexProblemTask(prompt);'), "R40 task detection is not restricted to teach mode.");
assert.ok(source.includes('mode==="teach"?TUTOR_R40_PROTOCOL:""') || source.includes('complexProblemTask?TUTOR_R40_PROTOCOL'), "Unified R40 policy is not wired through teach mode.");
assert.ok(source.includes("function isR38StructuredTask(prompt:string)"), "R38 structured-task classifier missing.");
assert.ok(source.includes("function isR39ScenarioTask(prompt:string)"), "R39 scenario-task classifier missing.");
assert.ok(source.includes('const rolePlayTask=mode==="teach" && (isR39RolePlayTask(prompt) || isContinuingR39RolePlay(history));'), "R39 role-play classification must persist across short learner replies.");
assert.ok(source.includes('const scenarioTask=mode==="teach" && (isR39ScenarioTask(prompt) || rolePlayTask);'), "R39 scenario-task classifier missing.");
assert.ok(source.includes("rolePlayContextCandidate ? 8") && source.includes("rolePlayContextCandidate ? 1000"), "Role-play history bounds are missing.");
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
assert.ok(source.includes("structuredTutorTask=mode===" + '"teach"' + " && (pathRequest || diagnosticRequest || curriculumAssessmentTask || scenarioTask || complexProblemTask)"), "R40 tasks are not included in teach-mode structured tasks.");
assert.ok(source.includes("rolePlayTask ? 1600 : scenarioTask ? 3600"), "R39 role-play output budget must be bounded independently from longer simulations.");
assert.ok(source.includes("const capacityLimited=failedStatus===429 || (failedStatus===413 && !/tokens per minute|TPM/i.test(failedDetail))"), "TPM 413 errors must not trigger a redundant alternate-model retry.");
const runtimePolicyMatch = source.match(/const TUTOR_R39_ROLEPLAY_RUNTIME = "([^"]*)";/);
assert.ok(runtimePolicyMatch, "Compact R39 role-play runtime policy is missing.");
assert.ok(runtimePolicyMatch[1].length < 4000, "Compact R39 role-play runtime policy exceeds its size budget.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? 1800 : curriculumAssessmentTask ? 3600 : (pathRequest || diagnosticRequest) ? 2400 : rolePlayTask ? 1600 : scenarioTask ? 3600 : complexProblemTask ? 4000 : deepTutorTask ? 1550 : repairRequest ? 1250 : 1000;'), "R40 bounded output budget or existing task-budget precedence changed.");
assert.ok(source.includes('reasoning_effort:deepTutorTask || structuredTutorTask ? "medium" : "low"'), "Existing structured-task reasoning effort selection missing.");
assert.ok(source.includes("return explicit || numerical || longOrDense || isR38StructuredTask(prompt) || isR39ScenarioTask(prompt) || isR40ComplexProblemTask(prompt);"), "R40 tasks do not select deeper reasoning.");
assert.ok(source.includes('complexProblemTask?TUTOR_R40_PROTOCOL:TUTOR_R40_PROTOCOL.split("'), "Routine teaching does not include the R40 extension.");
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

console.log("Ask Einstein Tutor r40.1 refinement validation: R37 adaptive cognition, R38 curriculum/assessment, R39 situated simulation, R40 systems/problem-solving and platform safeguards passed.");
