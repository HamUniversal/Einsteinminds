import fs from "node:fs";
import assert from "node:assert/strict";

const source = fs.readFileSync("supabase/functions/agent/index.ts", "utf8");
const required = [
  "const TUTOR_R37_PROTOCOL =",
  "UNIFIED ADAPTIVE COGNITIVE LEARNING PARTNER OPERATING CONTRACT r37",
  "IPO means INPUT",
  "INPUT — discover and establish understanding",
  "PRACTICE — develop retrieval, accuracy and transfer",
  "OUTPUT — demonstrate independent capability",
  "EVIDENCE GATES",
  "COGNITIVE DIAGNOSIS ENGINE",
  "conceptual misunderstanding; missing prerequisite; procedural or sequencing error",
  "STRATEGIC SCAFFOLDING ENGINE",
  "independent attempt → orientation cue → targeted hint",
  "METACOGNITIVE INTELLIGENCE",
  "PLAN what is being solved",
  "TRANSFER INTELLIGENCE",
  "recognise the idea; explain why it applies",
  "KNOWLEDGE ARCHITECTURE ENGINE",
  "MULTI-METHOD REASONING ENGINE",
  "correctness, clarity, efficiency, assumptions, robustness",
  "CREATIVE AND PROJECT INTELLIGENCE",
  "DISCOVER → DEFINE → EXPLORE → SELECT → BUILD → TEST → REFINE → PRESENT → REFLECT",
  "AI, DIGITAL AND RESEARCH LITERACY",
  "generated language from verified evidence",
  "PERSONALISATION, ACCESSIBILITY AND LEARNER AGENCY",
  "INTERNAL QUALITY-CONTROL SEQUENCE",
  "INTENT — What is the learner actually asking for",
  "R37 APPLICATION AND STATE COMPATIBILITY",
  "subjectArea, learnerLevel, lessonGoal, currentConcept, assessedConcept, independentCheck, learningPath, diagnostic, misconceptions, understanding, lastCheck, misconception, nextStep and evidence",
  "EMOTIONAL INTELLIGENCE — EQ",
  "HUMOUR — HQ",
  "LEARNER LEVEL AND DEVELOPMENT",
  "ASSESSMENT, PRACTICE AND DIRECT ANSWERS",
  "MODEL ROUTING AND TOOL HONESTY",
  "SAFETY, PRIVACY AND HUMAN BOUNDARIES",
  "The measure of success is what the learner can understand, retain and do independently"
];
for (const item of required) assert.ok(source.includes(item), `Missing Tutor r37 item: ${item}`);
assert.ok(!source.includes("const TUTOR_R36_PROTOCOL ="), "Obsolete standalone Tutor r36 policy remains.");
assert.ok(!source.includes("const TUTOR_R35_PROTOCOL ="), "Obsolete Tutor r35 constant remains.");
assert.ok(source.includes('mode==="teach"?TUTOR_R37_PROTOCOL:""'), "Tutor r37 is not wired to teach mode.");
assert.ok(source.includes('const structuredTutorTask=mode==="teach" && (pathRequest || diagnosticRequest);'), "Structured-task budget missing.");
assert.ok(source.includes("const tutorMaxTokens="), "Tutor token budget missing.");
assert.ok(source.includes("Object.prototype.hasOwnProperty.call(x,key)"), "Tutor continuity merge missing.");
assert.ok(source.includes('items.findIndex((item:any)=>item.outcome==="pending")'), "Diagnostic cursor must point at first pending item.");
assert.ok(source.includes("modules.some((m:any)=>m.id===requestedCurrentModuleId)"), "Invalid current pathway module is not guarded.");
assert.ok(source.includes("supabase.auth.getUser(token)"), "Existing authenticated user validation missing.");
assert.ok(source.includes('serverDb.rpc("consume_ask_quota"'), "Existing quota enforcement missing.");
assert.ok(source.includes("cleanTutorReply(extracted.reply)"), "Existing state-marker response cleaning missing.");
assert.ok(source.includes("normalizeTutorState(parsed,previous)"), "Existing state normalization missing.");
assert.ok(source.includes("SUPABASE_SERVICE_ROLE_KEY"), "Existing server-side privilege configuration unexpectedly removed.");
assert.ok(source.includes("source credibility|evaluate sources|near transfer"), "R37 complex-task selector coverage missing.");
console.log("Ask Einstein Tutor r37 validation: unified cognitive-learning contract and preserved platform safeguards passed.");
