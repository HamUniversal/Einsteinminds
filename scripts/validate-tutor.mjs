import fs from "node:fs";
import assert from "node:assert/strict";

const source = fs.readFileSync("supabase/functions/agent/index.ts", "utf8");
const required = [
  "const TUTOR_R39_PROTOCOL =",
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
  "R39 is additive. Preserve the complete R37 and R38 foundations"
];
for (const item of required) assert.ok(source.includes(item), `Missing Tutor r39 item: ${item}`);
assert.ok(!source.includes("const TUTOR_R38_PROTOCOL ="), "Obsolete standalone R38 policy remains.");
assert.ok(!source.includes("const TUTOR_R37_PROTOCOL ="), "Obsolete standalone R37 policy remains.");
assert.ok(!source.includes("const TUTOR_R36_PROTOCOL ="), "Obsolete standalone R36 policy remains.");
assert.ok(source.includes('mode==="teach"?TUTOR_R39_PROTOCOL:""'), "Tutor r39 is not wired to teach mode.");
assert.ok(source.includes("function isR38StructuredTask(prompt:string)"), "R38 structured-task classifier missing.");
assert.ok(source.includes("function isR39ScenarioTask(prompt:string)"), "R39 scenario-task classifier missing.");
assert.ok(source.includes("curriculumOrAssessment"), "R38 curriculum/assessment intent matching missing.");
assert.ok(source.includes("scenarioForm"), "R39 scenario-form matching missing.");
assert.ok(source.includes('const curriculumAssessmentTask=mode==="teach" && isR38StructuredTask(prompt);'), "R38 task detection is not restricted to teach mode.");
assert.ok(source.includes('const scenarioTask=mode==="teach" && isR39ScenarioTask(prompt);'), "R39 task detection is not restricted to teach mode.");
assert.ok(source.includes("structuredTutorTask=mode===" + '"teach"' + " && (pathRequest || diagnosticRequest || curriculumAssessmentTask || scenarioTask)"), "R39 scenario tasks are not marked as structured tutor tasks.");
assert.ok(source.includes('const tutorMaxTokens=mode!=="teach" ? 1800 : curriculumAssessmentTask ? 3600 : (pathRequest || diagnosticRequest) ? 2400 : scenarioTask ? 3600 : deepTutorTask ? 1550 : repairRequest ? 1250 : 1000;'), "R39 bounded output budget or existing task-budget precedence changed.");
assert.ok(source.includes('reasoning_effort:deepTutorTask || structuredTutorTask ? "medium" : "low"'), "Existing structured-task reasoning effort selection missing.");
assert.ok(source.includes("return explicit || numerical || longOrDense || isR38StructuredTask(prompt) || isR39ScenarioTask(prompt);"), "R39 tasks do not select deeper reasoning.");
assert.ok(source.includes("Object.prototype.hasOwnProperty.call(x,key)"), "Tutor continuity merge missing.");
assert.ok(source.includes("supabase.auth.getUser(token)"), "Existing authenticated user validation missing.");
assert.ok(source.includes('serverDb.rpc("consume_ask_quota"'), "Existing quota enforcement missing.");
assert.ok(source.includes("cleanTutorReply(extracted.reply)"), "Existing state-marker response cleaning missing.");
assert.ok(source.includes("normalizeTutorState(parsed,previous)"), "Existing state normalization missing.");
assert.ok(source.includes("SUPABASE_SERVICE_ROLE_KEY"), "Existing server-side privilege configuration unexpectedly removed.");
assert.ok(source.includes('items.findIndex((item:any)=>item.outcome==="pending")'), "Diagnostic cursor must point at first pending item.");
assert.ok(source.includes("modules.some((m:any)=>m.id===requestedCurrentModuleId)"), "Invalid current pathway module is not guarded.");
assert.ok(source.includes("source credibility|evaluate sources|near transfer"), "R37 reasoning coverage missing.");
console.log("Ask Einstein Tutor r39 validation: R37 adaptive cognition, R38 curriculum/assessment, R39 situated simulation and platform safeguards passed.");
