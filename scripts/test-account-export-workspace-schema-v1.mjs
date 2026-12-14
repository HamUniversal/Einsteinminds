import assert from "node:assert/strict";
import {
  ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
  inspectAccountExportWorkspaceV1,
} from "../supabase/functions/_shared/account-export-workspace-schema-v1.mjs";

function makeTutorSnapshot() {
  const at = 1797250000000;
  return {
    active: true, topic: "fractions", completedTurns: 2, startedAt: at, lastActivityAt: at + 1000,
    subjectArea: "mathematics", learnerLevel: "beginner", lessonGoal: "Understand fractions",
    currentConcept: "equivalent fractions", assessedConcept: "same denominator",
    independentCheck: true, pathRequest: false, diagnosticRequest: false,
    diagnostic: {
      id: "diagnostic-a", goal: "Baseline fraction understanding", subjectArea: "mathematics",
      status: "in_progress", currentIndex: 1,
      items: [
        { concept: "numerator", difficulty: "beginner", questionType: "recall", outcome: "correct", evidence: "Identified the numerator." },
        { concept: "denominator", difficulty: "beginner", questionType: "explain", outcome: "pending", evidence: "" },
        { concept: "equivalent fractions", difficulty: "foundation", questionType: "apply", outcome: "pending", evidence: "" },
      ],
      strengths: ["Identifies numerator"], gaps: ["Equivalent fractions"],
      recommendedLevel: "beginner", confidence: "medium", summary: "A short baseline.", completedItems: 1,
    },
    misconceptions: [{
      subjectArea: "mathematics", concept: "Numerator and denominator",
      pattern: "Treats both values as totals", evidence: "A synthetic example",
      repairApproach: "Use a visual model", confidence: "medium",
    }],
    repairRequest: false,
    repairTarget: null,
    learningPath: {
      pathId: "fractions-path", title: "Fractions pathway", goal: "Build fraction fluency",
      subjectArea: "mathematics", learnerLevel: "beginner", estimatedSessions: 6, currentModuleId: "m1",
      modules: [
        { id: "m1", sequence: 1, title: "Parts", objective: "Name equal parts", concepts: ["numerator"], prerequisites: [], assessmentCriteria: "Identify parts" },
        { id: "m2", sequence: 2, title: "Equivalence", objective: "Recognize equivalent fractions", concepts: ["equivalent fractions"], prerequisites: ["m1"], assessmentCriteria: "Match equivalent forms" },
        { id: "m3", sequence: 3, title: "Comparison", objective: "Compare fractions", concepts: ["compare fractions"], prerequisites: ["m1", "m2"], assessmentCriteria: "Compare correctly" },
      ],
    },
    masteryLedger: [{
      key: "mathematics:fractions", subjectArea: "mathematics", concept: "Fractions",
      status: "developing", lastOutcome: "correct", attempts: 2, correct: 1,
      independentCorrect: 1, partial: 0, incorrect: 1, streak: 1,
      questionHistory: [{ key: "question-a", outcome: "correct", independent: true, seenAt: at }],
      firstSeenAt: at, lastSeenAt: at, reviewDueAt: null,
    }],
    masterySeen: ["fractions"], understanding: "developing", lastCheck: "correct",
    misconception: "", nextStep: "", evidence: "",
  };
}
const tutorSnapshot = makeTutorSnapshot();

const workspace = {
  sbMin: true,
  uiDefaultsVersion: 1,
  lang: "en",
  theme: "dark",
  tsize: "M",
  tsMig: true,
  onboarded: true,
  route: "portfolio",
  routeParam: "math",
  discoverGroup: 7,
  pfTab: "goals",
  settingsTab: "appearance",
  chatAuto: true,
  cloudSavedAt: 1797250000000,
  lastDomain: "math",
  domains: ["math", "eng", "arts"],
  sound: false,
  notificationsEnabled: true,
  notificationSound: false,
  prompts: { day: "2026-12-14", used: 7 },
  preview: { used: true, ended: false },
  session: { remember: true },
  focus: {
    day: "2026-12-14",
    sessions: { "2026-12-13": 2, "2026-12-14": 1 },
  },
  wellbeing: {
    moods: [{ at: 1797250000000, s: 4, note: "Felt focused today." }],
    sleepHabits: [0, 2, 7],
    breathSessions: 3,
    winddowns: 1,
  },
  arcade: {
    math: { best: Array(10).fill(0).map((_, i) => i * 10), stars: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0] },
    matrix: { best: Array(10).fill(0), stars: Array(10).fill(0) },
    word: { best: Array(10).fill(0), stars: Array(10).fill(0) },
  },
  mastery: { mb: true, mm: false, ws: false, awardedAt: null, amount: 0 },
  bonus: 0,
  billing: "yearly",
  referral: { code: "learner-ref-abc123" },
  provider: { name: "none" },
  space: { autoTr: true },
  user: {
    name: "Synthetic Learner",
    displayName: "Synthetic Learner",
    role: "student",
    avatar: 0,
    avatarData: "data:image/png;base64,QUJD",
    accountType: "learner_minimum_age",
    ageBand: "minimum_age_attested",
    supervisedLearner: false,
    createdAt: 1797250000000,
    saved: ["math:fractions:starter", "g:word"],
    history: [{
      id: "math:fractions:starter",
      name: "Fractions starter",
      url: "https://example.invalid/fractions",
      at: 1797250000000,
    }],
    goals: [{
      id: "goal-a", text: "Learn fractions", done: false, at: 1797250000000,
      status: "active", priority: "med", target: "", notes: "Practice daily",
      archived: false, preset: null, progress: 25,
    }],
    learning: [{
      id: "learning-a", kind: "web", refId: null, name: "Fractions guide",
      url: "https://example.invalid/guide", note: "Reference material", icon: "book",
      progress: 40, status: "inProgress", sessions: 2, lastPractised: 1797250000000,
      note2: "Review numerator examples", _celebrated: false,
    }],
    assessItems: [{
      id: "assessment-a", refId: null, name: "Practice fractions",
      url: "https://example.invalid/practice", icon: "book", attempts: 0,
      best: null, lastPractised: null, progress: 0,
    }],
    cvs: [{
      id: "cv-text-a", title: "My CV", text: "Synthetic CV content",
      at: 1797250000000, role: "Student",
    }],
    cv: {
      profile: {
        name: "Synthetic Learner", headline: "Student", location: "",
        email: "learner@example.invalid", site: "", about: "",
      },
      sections: {
        experience: [{
          id: "cv-entry-a", title: "Project", org: "School", loc: "",
          start: "2025", end: "__present", desc: "Built a project",
          bullets: ["Designed a model"], links: ["https://example.invalid/project"],
        }],
        education: [],
      },
      order: ["experience", "education", "skills", "projects", "licenses",
        "languages", "volunteering", "publications", "honors"],
      updated: 1797250000000,
    },
    notes: {
      folders: [{ id: "folder-a", name: "Learning notes" }],
      notes: [{
        id: "note-a", folder: "folder-a", title: "My fractions note",
        html: "<div><h1>Fractions</h1><p>My own learning notes.</p></div>",
        tags: ["math", "reflection"], pinned: true, locked: null,
        created: 1797250000000, updated: 1797250001000,
      }],
    },
    journal: [{ at: 1797250000000, text: "Legacy journal entry remains preserved." }],
  },
  activeAskThreadId: "thread-a",
  askThreads: [{
    id: "thread-a", title: "Fractions", createdAt: 1797250000000, updatedAt: 1797250001000,
    messages: [
      { role: "user", text: "My question" },
      { role: "assistant", lead: "Let's explore fractions.", steps: ["Start with equal parts."],
        why: "A whole can be split into equal pieces.",
        sources: [{ id: "resource-a", name: "Fractions guide" },
          { id: "resource-b", name: "Visual fractions", url: "https://example.invalid/visual" }] },
    ],
    tutor: structuredClone(tutorSnapshot),
  }],
  tutor: structuredClone(tutorSnapshot),
  assess: { done: {} },
};

const original = JSON.stringify(workspace);
const report = inspectAccountExportWorkspaceV1(workspace);
assert.equal(report.schemaVersion, ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1);
assert.equal(report.status, "partial");
assert.equal(report.complete, false);
for (const path of [
  "preferences", "domains", "prompts", "preview", "session", "focus", "wellbeing",
  "arcade", "mastery", "bonus", "billing", "referral", "provider", "domains", "space", "space.autoTr", "user.saved", "user.history",
  "user.goals", "user.learning", "user.assessItems", "user.cvs", "user.cv",
  "askThreads", "askThreads.messages", "askThreads.tutor", "activeAskThreadId", "tutor",
  "user.notes.structure", "user.journal", "user.profile",
  "route", "routeParam", "discoverGroup", "pfTab", "settingsTab", "chatAuto", "cloudSavedAt",
]) {
  assert.ok(report.validatedPaths.includes(path), "Expected validated path: " + path);
}
assert.ok(report.validatedPaths.includes("assess"));
assert.ok(report.validatedPaths.includes("user"),
  "The user parent may validate only after its profile and every present child section pass.");
assert.ok(!report.unverifiedPaths.includes("user"));
for (const path of ["user.notes", "user.notes.content"]) {
  assert.ok(report.validatedPaths.includes(path), "Expected allowlisted note path: " + path);
}
assert.equal(JSON.stringify(workspace), original, "Validation must never mutate or drop source content.");
assert.equal(workspace.user.goals[0].text, "Learn fractions", "Validated authored goal content remains intact.");

const malformedTopLevel = structuredClone(workspace);
malformedTopLevel.domains = ["math", "math"];
malformedTopLevel.billing = "annual";
malformedTopLevel.provider = { name: "none", futureMode: true };
malformedTopLevel.route = "unknown-page";
malformedTopLevel.routeParam = "unknown-domain";
malformedTopLevel.discoverGroup = 8;
malformedTopLevel.pfTab = "future-tab";
malformedTopLevel.settingsTab = "future-setting";
malformedTopLevel.chatAuto = "yes";
malformedTopLevel.cloudSavedAt = "not-a-timestamp";
const malformedTopLevelReport = inspectAccountExportWorkspaceV1(malformedTopLevel);
assert.ok(malformedTopLevelReport.invalidPaths.includes("domains"));
assert.ok(malformedTopLevelReport.invalidPaths.includes("billing"));
assert.ok(malformedTopLevelReport.invalidPaths.includes("provider"));
for (const path of ["route", "routeParam", "discoverGroup", "pfTab", "settingsTab", "chatAuto", "cloudSavedAt"]) {
  assert.ok(malformedTopLevelReport.invalidPaths.includes(path), "Expected invalid selector/session field: " + path);
}
assert.ok(malformedTopLevelReport.unknownPaths.includes("provider.futureMode"));
assert.ok(malformedTopLevelReport.validatedPaths.includes("referral"),
  "Referral absence is an explicit no-data state.");

const richText = structuredClone(workspace);
richText.user.notes.notes[0].html = "<div><h1>Title</h1><p><b>bold</b> <i>italic</i> <u>underlined</u> <s>struck</s> <a href=\"https://example.invalid/a?one=1&amp;two=2\">link</a></p><ul class=\"nt-check\"><li class=\"done\">done</li><li>next</li></ul><blockquote>quote</blockquote><pre>code</pre><hr><table><tbody><tr><td colspan=\"2\">cell</td></tr></tbody></table></div>";
const richTextBefore = JSON.stringify(richText);
const richTextReport = inspectAccountExportWorkspaceV1(richText);
assert.ok(richTextReport.validatedPaths.includes("user.notes.content"),
  "The traced note-editor formatting subset must validate.");
assert.ok(richTextReport.validatedPaths.includes("user.notes"));
assert.equal(JSON.stringify(richText), richTextBefore,
  "Rich-text validation must preserve the original HTML string.");

const unsafeNoteMarkup = [
  "<div><script>alert(1)</script></div>",
  "<img src=x onerror=\"alert(1)\">",
  "<p style=\"background:url(javascript:alert(1))\">text</p>",
  "<a href=\"javascript:alert(1)\">link</a>",
  "<a href=\"https://good.invalid\" onclick=\"alert(1)\">link</a>",
  "<div><b>unclosed</div>",
  "<!-- comment -->",
  "<svg><circle></circle></svg>",
];
for (const markup of unsafeNoteMarkup) {
  const candidate = structuredClone(workspace);
  candidate.user.notes.notes[0].html = markup;
  const candidateBefore = JSON.stringify(candidate);
  const candidateReport = inspectAccountExportWorkspaceV1(candidate);
  assert.ok(candidateReport.unverifiedPaths.includes("user.notes.content"),
    "Unsafe or unrecognized markup must remain unverified: " + markup);
  assert.ok(candidateReport.invalidPaths.includes("user.notes.content"),
    "Unsafe or unrecognized markup must be reported: " + markup);
  assert.equal(JSON.stringify(candidate), candidateBefore,
    "Note markup validation must not rewrite learner content.");
}



const malformed = structuredClone(workspace);
malformed.focus.sessions["2026-02-31"] = 4;
malformed.domains = ["math", "math", "future-domain"];
malformed.lastDomain = "unknown-domain";
malformed.wellbeing.futureMoodField = "preserve me";
malformed.space.groups = { classroom: { name: "Shared group", members: ["other-person"] } };
malformed.billing = "weekly";
malformed.provider = { name: "external", key: "PROVIDER_KEY_SENTINEL" };
malformed.referral = { code: "x", pending: { code: "OTHER_PERSON_CODE" }, ledger: [] };
malformed.wellbeing.moods[0].note = "x".repeat(401);
malformed.user.history[0].url = "javascript:alert(1)";
malformed.user.goals[0].target = "2026-02-31";
malformed.user.learning[0].url = "javascript:alert(2)";
malformed.user.assessItems[0].best = 101;
malformed.assess.done.b_math = { F: 101 };
malformed.user.cv.sections.experience[0].futureField = "unknown CV field";
malformed.user.avatarData = "data:image/svg+xml,<svg onload=alert(1)>";
malformed.user.role = "admin";
malformed.user.notes.notes[0].futureField = "unknown note field";
malformed.user.notes.notes[0].locked = { salt: "test-salt", hash: "test-hash" };
malformed.user.journal[0].futureField = "unknown journal field";
malformed.askThreads[0].messages[1].sources[1].url = "javascript:alert(3)";
malformed.askThreads[0].messages[1].futureField = "unknown assistant field";
malformed.tutor.learningPath.modules[1].prerequisites = ["not-a-real-module"];
malformed.askThreads[0].tutor.masteryLedger[0].questionHistory[0].outcome = "invalid-outcome";
const malformedBefore = JSON.stringify(malformed);
const invalid = inspectAccountExportWorkspaceV1(malformed);
assert.ok(invalid.invalidPaths.includes("focus"));
assert.ok(invalid.invalidPaths.includes("domains"));
assert.ok(invalid.invalidPaths.includes("lastDomain"));
assert.ok(invalid.unverifiedPaths.includes("preferences"));
assert.ok(invalid.invalidPaths.includes("wellbeing"));
assert.ok(invalid.invalidPaths.includes("space"));
assert.ok(invalid.unverifiedPaths.includes("space"));
assert.ok(invalid.invalidPaths.includes("billing"));
assert.ok(invalid.invalidPaths.includes("provider"));
assert.ok(invalid.invalidPaths.includes("referral"));
assert.ok(invalid.unknownPaths.includes("provider.key"));
assert.ok(invalid.unknownPaths.includes("referral.pending"));
assert.ok(invalid.unknownPaths.includes("referral.ledger"));
assert.ok(invalid.invalidPaths.includes("user.history"));
assert.ok(invalid.invalidPaths.includes("user.goals"));
assert.ok(invalid.invalidPaths.includes("user.learning"));
assert.ok(invalid.invalidPaths.includes("user.assessItems"));
assert.ok(invalid.invalidPaths.includes("assess"));
assert.ok(invalid.unverifiedPaths.includes("assess.done"));
assert.ok(invalid.invalidPaths.includes("user.cv"));
assert.ok(invalid.invalidPaths.includes("user.notes"));
assert.ok(invalid.invalidPaths.includes("user.avatarData"));
assert.ok(invalid.invalidPaths.includes("user.role"));
assert.ok(invalid.unverifiedPaths.includes("user.profile"));
assert.ok(invalid.invalidPaths.includes("user.avatarData"));
assert.ok(invalid.invalidPaths.includes("user.role"));
assert.ok(invalid.invalidPaths.includes("user.journal"));
assert.ok(invalid.unknownPaths.includes("user.notes.notes[].futureField"));
assert.ok(invalid.unknownPaths.includes("user.journal[].futureField"));
assert.ok(invalid.invalidPaths.includes("askThreads[].messages"));
assert.ok(invalid.invalidPaths.includes("tutor"));
assert.ok(invalid.invalidPaths.includes("askThreads"));
assert.ok(invalid.invalidPaths.includes("askThreads[].tutor"));
assert.ok(invalid.unknownPaths.includes("askThreads[].messages[1].futureField"));
assert.ok(invalid.unknownPaths.includes("user.cv.sections.experience[].futureField"));
assert.ok(invalid.unknownPaths.includes("wellbeing.futureMoodField"));
assert.equal(JSON.stringify(malformed), malformedBefore, "Malformed and unknown fields must remain untouched for review.");

const future = structuredClone(workspace);
future.futureLearnerAssessment = { answer: "Preserve unknown learner content" };
const futureReport = inspectAccountExportWorkspaceV1(future);
assert.equal(futureReport.unknownPathCount, 1);
assert.ok(futureReport.unknownPaths.includes("state.futureLearnerAssessment"));
assert.equal(future.futureLearnerAssessment.answer, "Preserve unknown learner content");
assert.equal(futureReport.complete, false);

const nestedFuture = structuredClone(workspace);
nestedFuture.user.learning[0].futureProgressEvidence = { source: "new writer field" };
const nestedFutureReport = inspectAccountExportWorkspaceV1(nestedFuture);
assert.equal(nestedFutureReport.unknownPathCount, 1,
  "Nested unknown writer fields must contribute to the bounded unknown count.");
assert.ok(nestedFutureReport.unknownPaths.includes("user.learning[].futureProgressEvidence"));
assert.ok(nestedFutureReport.unverifiedPaths.includes("user"),
  "Unknown nested learner fields must keep the parent user object unverified.");
assert.ok(!nestedFutureReport.validatedPaths.includes("user"));


// A lean profile with lazily absent optional collections is a valid empty
// workspace shape, not evidence that those optional collections were dropped.
const leanUser = { user: { name: "Lean Learner", role: "student" } };
const leanUserBefore = JSON.stringify(leanUser);
const leanUserReport = inspectAccountExportWorkspaceV1(leanUser);
assert.ok(leanUserReport.validatedPaths.includes("space"),
  "An absent optional non-personal space preference is a validated no-data state.");
for (const path of ["route", "routeParam", "discoverGroup", "pfTab", "settingsTab", "chatAuto", "cloudSavedAt"]) {
  assert.ok(leanUserReport.validatedPaths.includes(path), "Absent optional UI/session field is a no-data state: " + path);
}
assert.ok(leanUserReport.validatedPaths.includes("user.profile"));
assert.ok(leanUserReport.validatedPaths.includes("user.notes"));
assert.ok(leanUserReport.validatedPaths.includes("user.notes.content"));
assert.ok(leanUserReport.validatedPaths.includes("user"));
assert.ok(!leanUserReport.unverifiedPaths.includes("user"));
assert.equal(JSON.stringify(leanUser), leanUserBefore,
  "Parent validation must not add empty collections or mutate the user object.");

const futureMessage = structuredClone(workspace);
futureMessage.askThreads[0].messages[1].futureTutorSignal = "new assistant field";
const futureMessageReport = inspectAccountExportWorkspaceV1(futureMessage);
assert.equal(futureMessageReport.unknownPathCount, 1);
assert.ok(futureMessageReport.unknownPaths.includes("askThreads[].messages[1].futureTutorSignal"));
assert.equal(futureMessage.askThreads[0].messages[1].futureTutorSignal, "new assistant field");

const futureTutor = structuredClone(workspace);
futureTutor.tutor.futureTutorExtension = { newSignal: true };
const futureTutorReport = inspectAccountExportWorkspaceV1(futureTutor);
assert.equal(futureTutorReport.unknownPathCount, 1);
assert.ok(futureTutorReport.unknownPaths.includes("tutor.futureTutorExtension"));
assert.ok(futureTutorReport.unverifiedPaths.includes("tutor"));
assert.equal(futureTutor.tutor.futureTutorExtension.newSignal, true);
assert.ok(futureMessageReport.unverifiedPaths.includes("askThreads"));
assert.ok(futureMessageReport.validatedPaths.includes("askThreads.tutor"));
assert.equal(nestedFuture.user.learning[0].futureProgressEvidence.source, "new writer field");

const oversizedUnknown = structuredClone(workspace);
for (let i = 0; i < 80; i++) oversizedUnknown["futureField" + i] = i;
const bounded = inspectAccountExportWorkspaceV1(oversizedUnknown);
assert.equal(bounded.unknownPathCount, 80);
assert.equal(bounded.unknownPaths.length, 50, "Only a bounded number of unknown path names may enter the manifest.");
assert.equal(bounded.complete, false);

const invalidRoot = inspectAccountExportWorkspaceV1([]);
assert.equal(invalidRoot.complete, false);
assert.deepEqual(invalidRoot.invalidPaths, ["workspace"]);

console.log("Workspace schema v1 passed: traced preferences, user profile/avatar, billing-cycle and projected referral/provider settings, focus, wellbeing, game, mastery, assessment, goals, learning links, CVs, Ask/Tutor, note-envelope, legacy journal and resource-history validation; note HTML allowlist, parent-user validation and unsafe-markup rejection; malformed/unknown path reporting; immutable source preservation; and explicit partial status.");
