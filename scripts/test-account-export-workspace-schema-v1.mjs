import assert from "node:assert/strict";
import {
  ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
  inspectAccountExportWorkspaceV1,
} from "../supabase/functions/_shared/account-export-workspace-schema-v1.mjs";

const workspace = {
  sbMin: true,
  uiDefaultsVersion: 1,
  lang: "en",
  theme: "dark",
  tsize: "M",
  tsMig: true,
  onboarded: true,
  lastDomain: "math",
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
  space: { autoTr: true },
  user: {
    displayName: "Synthetic Learner",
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
    notes: { folders: [], notes: [] },
    journal: [{ at: 1797250000000, text: "Legacy journal remains unverified." }],
  },
  askThreads: [{
    id: "thread-a", title: "Fractions", createdAt: 1797250000000, updatedAt: 1797250001000,
    messages: [
      { role: "user", text: "My question" },
      { role: "assistant", lead: "Let's explore fractions.", steps: ["Start with equal parts."],
        why: "A whole can be split into equal pieces.",
        sources: [{ id: "resource-a", name: "Fractions guide" },
          { id: "resource-b", name: "Visual fractions", url: "https://example.invalid/visual" }] },
    ],
    tutor: { active: true, topic: "fractions", learningPath: { modules: [] } },
  }],
  tutor: { active: false, topic: "fractions" },
  assess: { done: {} },
};

const original = JSON.stringify(workspace);
const report = inspectAccountExportWorkspaceV1(workspace);
assert.equal(report.schemaVersion, ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1);
assert.equal(report.status, "partial");
assert.equal(report.complete, false);
for (const path of [
  "preferences", "prompts", "preview", "session", "focus", "wellbeing",
  "arcade", "mastery", "bonus", "space.autoTr", "user.saved", "user.history",
  "user.goals", "user.learning", "user.assessItems", "user.cvs", "user.cv",
  "askThreads.messages",
]) {
  assert.ok(report.validatedPaths.includes(path), "Expected validated path: " + path);
}
for (const path of ["user", "askThreads", "askThreads.tutor", "tutor", "assess", "user.notes", "user.journal"]) {
  assert.ok(report.unverifiedPaths.includes(path), "Expected unverified path: " + path);
}
assert.equal(JSON.stringify(workspace), original, "Validation must never mutate or drop source content.");
assert.equal(workspace.user.goals[0].text, "Learn fractions", "Validated authored goal content remains intact.");

const malformed = structuredClone(workspace);
malformed.focus.sessions["2026-02-31"] = 4;
malformed.wellbeing.futureMoodField = "preserve me";
malformed.wellbeing.moods[0].note = "x".repeat(401);
malformed.user.history[0].url = "javascript:alert(1)";
malformed.user.goals[0].target = "2026-02-31";
malformed.user.learning[0].url = "javascript:alert(2)";
malformed.user.assessItems[0].best = 101;
malformed.user.cv.sections.experience[0].futureField = "unknown CV field";
malformed.askThreads[0].messages[1].sources[1].url = "javascript:alert(3)";
malformed.askThreads[0].messages[1].futureField = "unknown assistant field";
const malformedBefore = JSON.stringify(malformed);
const invalid = inspectAccountExportWorkspaceV1(malformed);
assert.ok(invalid.invalidPaths.includes("focus"));
assert.ok(invalid.invalidPaths.includes("wellbeing"));
assert.ok(invalid.invalidPaths.includes("user.history"));
assert.ok(invalid.invalidPaths.includes("user.goals"));
assert.ok(invalid.invalidPaths.includes("user.learning"));
assert.ok(invalid.invalidPaths.includes("user.assessItems"));
assert.ok(invalid.invalidPaths.includes("user.cv"));
assert.ok(invalid.invalidPaths.includes("askThreads.messages"));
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

const futureMessage = structuredClone(workspace);
futureMessage.askThreads[0].messages[1].futureTutorSignal = "new assistant field";
const futureMessageReport = inspectAccountExportWorkspaceV1(futureMessage);
assert.equal(futureMessageReport.unknownPathCount, 1);
assert.ok(futureMessageReport.unknownPaths.includes("askThreads[].messages[1].futureTutorSignal"));
assert.equal(futureMessage.askThreads[0].messages[1].futureTutorSignal, "new assistant field");
assert.ok(futureMessageReport.unverifiedPaths.includes("askThreads.tutor"));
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

console.log("Workspace schema v1 passed: traced preference, focus, wellbeing, game, mastery, saved-ID and resource-history validation; unknown/malformed path reporting; bounded diagnostics; immutable source preservation; and explicit partial status.");
