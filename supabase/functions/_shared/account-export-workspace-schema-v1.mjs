/**
 * Account export workspace schema v1.
 *
 * This is a deliberately partial, non-mutating validator for workspace records
 * whose writers have been traced in the SPA. It never strips or rewrites data.
 * Unknown and malformed content remains in the preview payload and is reported
 * so the caller can keep the archive incomplete. It is not a full allowlist.
 */
export const ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1 = "1.2.0";

const DOMAIN_IDS = new Set([
  "agri", "arts", "biz", "culinary", "design", "early", "emerging", "eng",
  "film", "fit", "game", "health", "human", "langcom", "law", "lead",
  "ling", "math", "music", "nat", "social", "space", "uni", "voca",
]);

const APP_ROUTES = new Set([
  "home", "explore", "domain", "games", "ask", "portfolio", "discover",
  "assessment", "focus", "pricing", "settings", "saved",
]);
const PORTFOLIO_TABS = new Set([
  "overview", "goals", "learning", "journal", "cv", "saved", "achievements", "analytics", "referral",
]);
const SETTINGS_TABS = new Set([
  "account", "appearance", "notifications", "language", "data", "admin",
  "about", "backups", "legal",
]);

const TOP_LEVEL_KEYS = new Set([
  "sbMin", "uiDefaultsVersion", "lang", "theme", "tsize", "tsMig", "onboarded", "personalization",
  "route", "routeParam", "user", "guestSaved", "prompts", "chat", "askThreads",
  "activeAskThreadId", "tutor", "domains", "focus", "assess", "billing",
  "discoverGroup", "pfTab", "settingsTab", "queue", "audit", "preview",
  "lastDomain", "sound", "notificationsEnabled", "notificationSound",
  "notifications", "accounts", "arcade", "wellbeing", "session", "bonus",
  "mastery", "referral", "connections", "chats", "space", "spell", "provider",
  "bookings", "chatAuto", "cloudSavedAt",
  "saved", "goals", "portfolio", "journal", "moods", "quizHist",
  "st", "lim", "sess", "week", "settings", "recSeed", "usage", "handoffs", "events",
]);

const KNOWN_UNVERIFIED_TOP_LEVEL = new Set([
  "user", "guestSaved", "chat", "askThreads", "activeAskThreadId", "tutor",
  "domains", "assess", "queue", "audit", "accounts", "referral",
  "connections", "chats", "space", "spell", "provider", "bookings", "personalization",
]);

const MAX_REPORTED_PATHS = 50;
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isString = (value, max, min = 0) => typeof value === "string" && value.length <= max && value.length >= min;
const isBool = value => typeof value === "boolean";
const isCount = value => Number.isSafeInteger(value) && value >= 0;
const isTimestamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
const isPercent = value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
const isNullableTimestamp = value => value === null || isTimestamp(value);
const MAX_WORKSPACE_TEXT_LENGTH = 430000;
const isDateKey = value => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value + "T00:00:00.000Z"))
  && new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value;

function hasOnlyKeys(value, keys, path, reportUnknown) {
  if (!isRecord(value)) return false;
  let valid = true;
  for (const key of Object.keys(value)) {
    if (!keys.has(key)) {
      valid = false;
      if (typeof reportUnknown === "function") reportUnknown(path + "." + key);
    }
  }
  return valid;
}
function safeUrl(value) {
  if (!isString(value, 2048, 1)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:")
      && !url.username && !url.password;
  } catch {
    return false;
  }
}

const TUTOR_SUBJECTS = new Set([
  "mathematics", "physics", "chemistry", "biology", "earth-science", "computer-science",
  "robotics-engineering", "languages", "history-civics", "social-sciences", "literature",
  "arts-design", "economics-business", "health-education", "law-finance", "vocational",
  "reading-literacy", "interdisciplinary", "unspecified",
]);
const TUTOR_LEVELS = new Set(["unspecified", "foundation", "beginner", "intermediate", "advanced", "university", "postgraduate"]);
const isEnumValue = (value, set) => typeof value === "string" && set.has(value);
const isTextValue = (value, max, min = 0) => isString(value, max, min);


/*
 * Validate the rich-text subset emitted by the Portfolio note editor.
 * This is a non-mutating structural check, not an HTML rewrite. Unknown tags,
 * attributes, malformed nesting and unsafe links stay in the source payload
 * and keep the note-content source unverified.
 */
const NOTE_HTML_TAGS = new Set([
  "a", "b", "blockquote", "br", "div", "em", "h1", "h2", "hr", "i",
  "li", "ol", "p", "pre", "s", "strike", "strong", "table", "tbody",
  "td", "th", "tr", "u", "ul",
]);
const NOTE_HTML_VOID_TAGS = new Set(["br", "hr"]);
const NOTE_HTML_MAX_NODES = 50000;
const NOTE_HTML_MAX_DEPTH = 100;

function isSafeNoteHtml(value) {
  if (!isString(value, MAX_WORKSPACE_TEXT_LENGTH)) return false;
  const stack = [];
  let cursor = 0;
  let nodeCount = 0;

  while (cursor < value.length) {
    const open = value.indexOf("<", cursor);
    const textEnd = open === -1 ? value.length : open;
    const text = value.slice(cursor, textEnd);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) return false;
    if (open === -1) break;

    let quote = "";
    let close = -1;
    for (let i = open + 1; i < value.length; i++) {
      const ch = value[i];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        close = i;
        break;
      } else if (ch === "<") {
        return false;
      }
    }
    if (close === -1 || quote) return false;

    const token = value.slice(open + 1, close);
    if (!token || token[0] === "!" || token[0] === "?") return false;
    const closing = token[0] === "/";
    const body = closing ? token.slice(1) : token;
    const tagMatch = /^([A-Za-z][A-Za-z0-9]*)([\s\S]*)$/.exec(body);
    if (!tagMatch) return false;
    const tag = tagMatch[1].toLowerCase();
    let rest = tagMatch[2];

    if (!NOTE_HTML_TAGS.has(tag)) return false;
    nodeCount += 1;
    if (nodeCount > NOTE_HTML_MAX_NODES) return false;

    if (closing) {
      if (rest.trim() !== "" || NOTE_HTML_VOID_TAGS.has(tag) || stack.pop() !== tag) return false;
      cursor = close + 1;
      continue;
    }

    let selfClosing = false;
    rest = rest.trim();
    if (rest.endsWith("/")) {
      selfClosing = true;
      rest = rest.slice(0, -1).trimEnd();
    }
    if (selfClosing && !NOTE_HTML_VOID_TAGS.has(tag)) return false;

    const seenAttributes = new Set();
    let attrCursor = 0;
    while (attrCursor < rest.length) {
      while (/\s/u.test(rest[attrCursor] || "")) attrCursor += 1;
      if (attrCursor >= rest.length) break;
      const attrMatch = /^([A-Za-z_:][A-Za-z0-9:._-]*)/.exec(rest.slice(attrCursor));
      if (!attrMatch) return false;
      const attribute = attrMatch[1].toLowerCase();
      attrCursor += attrMatch[1].length;
      while (/\s/u.test(rest[attrCursor] || "")) attrCursor += 1;
      if (rest[attrCursor] !== "=") return false;
      attrCursor += 1;
      while (/\s/u.test(rest[attrCursor] || "")) attrCursor += 1;
      const delimiter = rest[attrCursor];
      if (delimiter !== '"' && delimiter !== "'") return false;
      attrCursor += 1;
      const valueEnd = rest.indexOf(delimiter, attrCursor);
      if (valueEnd === -1) return false;
      const attributeValue = rest.slice(attrCursor, valueEnd);
      attrCursor = valueEnd + 1;
      if (seenAttributes.has(attribute)) return false;
      seenAttributes.add(attribute);

      if (tag === "a" && attribute === "href") {
        // Require a literal HTTP(S) scheme before URL parsing so entity-obfuscated
        // schemes cannot be accepted by the structural validator.
        if (!/^https?:\/\//i.test(attributeValue) || !safeUrl(attributeValue)) return false;
      } else if (tag === "ul" && attribute === "class" && attributeValue === "nt-check") {
        // The only list class written by the native checklist control.
      } else if (tag === "li" && attribute === "class" && attributeValue === "done") {
        // The only list-item class written by checklist interaction.
      } else if ((tag === "td" || tag === "th")
        && (attribute === "colspan" || attribute === "rowspan")
        && /^[1-9][0-9]?$/.test(attributeValue)
        && Number(attributeValue) <= 100) {
        // Bounded table cell span.
      } else {
        return false;
      }
    }

    if (tag === "a" && !seenAttributes.has("href")) return false;
    if (!NOTE_HTML_VOID_TAGS.has(tag)) {
      if (stack.length >= NOTE_HTML_MAX_DEPTH) return false;
      stack.push(tag);
    }
    cursor = close + 1;
  }

  return stack.length === 0;
}

function validateTutorMisconception(value, path, unknown) {
  const keys = new Set(["subjectArea", "concept", "pattern", "evidence", "repairApproach", "confidence"]);
  return hasOnlyKeys(value, keys, path, unknown)
    && isEnumValue(value.subjectArea, TUTOR_SUBJECTS)
    && isTextValue(value.concept, 120, 1)
    && isTextValue(value.pattern, 150)
    && isTextValue(value.evidence, 160)
    && isTextValue(value.repairApproach, 160)
    && isEnumValue(value.confidence, new Set(["low", "medium", "high"]));
}

function validateTutorDiagnostic(value, path, unknown) {
  if (!isRecord(value)) return false;
  const keys = new Set([
    "id", "goal", "subjectArea", "status", "currentIndex", "items",
    "strengths", "gaps", "recommendedLevel", "confidence", "summary", "completedItems",
  ]);
  let valid = hasOnlyKeys(value, keys, path, unknown)
    && isTextValue(value.id, 48, 1)
    && isTextValue(value.goal, 180)
    && isEnumValue(value.subjectArea, TUTOR_SUBJECTS)
    && isEnumValue(value.status, new Set(["in_progress", "completed"]))
    && Array.isArray(value.items) && value.items.length >= 3 && value.items.length <= 8
    && isCount(value.currentIndex) && value.currentIndex <= value.items.length
    && isEnumValue(value.recommendedLevel, TUTOR_LEVELS)
    && isEnumValue(value.confidence, new Set(["low", "medium", "high"]))
    && isTextValue(value.summary, 320)
    && isCount(value.completedItems) && value.completedItems <= value.items.length;
  if (!valid && !Array.isArray(value.items)) return false;
  if (Array.isArray(value.items)) {
    const itemKeys = new Set(["concept", "difficulty", "questionType", "outcome", "evidence"]);
    const difficulties = new Set(["unspecified", "foundation", "beginner", "intermediate", "advanced", "university", "postgraduate"]);
    const questionTypes = new Set(["recall", "explain", "apply", "calculate", "interpret", "analyse", "create", "compare"]);
    const outcomes = new Set(["pending", "correct", "partial", "incorrect"]);
    for (const [index, item] of value.items.entries()) {
      const itemPath = path + ".items[" + index + "]";
      if (!hasOnlyKeys(item, itemKeys, itemPath, unknown)
        || !isTextValue(item.concept, 120, 1)
        || !isEnumValue(item.difficulty, difficulties)
        || !isEnumValue(item.questionType, questionTypes)
        || !isEnumValue(item.outcome, outcomes)
        || !isTextValue(item.evidence, 150)) valid = false;
    }
  }
  for (const key of ["strengths", "gaps"]) {
    const values = value[key];
    if (!Array.isArray(values) || values.length > 6 || !values.every(item => isTextValue(item, 100))) valid = false;
  }
  return valid;
}

function validateTutorLearningPath(value, path, unknown) {
  if (!isRecord(value)) return false;
  const keys = new Set([
    "pathId", "title", "goal", "subjectArea", "learnerLevel",
    "estimatedSessions", "currentModuleId", "modules",
  ]);
  let valid = hasOnlyKeys(value, keys, path, unknown)
    && isTextValue(value.pathId, 40, 1)
    && isTextValue(value.title, 120)
    && isTextValue(value.goal, 180)
    && isEnumValue(value.subjectArea, TUTOR_SUBJECTS)
    && isEnumValue(value.learnerLevel, TUTOR_LEVELS)
    && Number.isSafeInteger(value.estimatedSessions) && value.estimatedSessions >= 1 && value.estimatedSessions <= 100
    && isTextValue(value.currentModuleId, 16)
    && Array.isArray(value.modules) && value.modules.length >= 3 && value.modules.length <= 7;
  if (!Array.isArray(value.modules)) return false;
  const moduleIds = new Set();
  const moduleKeys = new Set(["id", "sequence", "title", "objective", "concepts", "prerequisites", "assessmentCriteria"]);
  const priorIds = new Set();
  for (const [index, item] of value.modules.entries()) {
    const itemPath = path + ".modules[" + index + "]";
    const itemValid = hasOnlyKeys(item, moduleKeys, itemPath, unknown)
      && isTextValue(item.id, 16, 1)
      && !moduleIds.has(item.id)
      && item.sequence === index + 1
      && isTextValue(item.title, 100)
      && isTextValue(item.objective, 180)
      && Array.isArray(item.concepts) && item.concepts.length >= 1 && item.concepts.length <= 3
      && item.concepts.every(concept => isTextValue(concept, 100, 1))
      && Array.isArray(item.prerequisites) && item.prerequisites.length <= 6
      && item.prerequisites.every(id => isTextValue(id, 16, 1) && priorIds.has(id))
      && isTextValue(item.assessmentCriteria, 160);
    if (!itemValid) valid = false;
    if (isTextValue(item?.id, 16, 1)) {
      moduleIds.add(item.id);
      priorIds.add(item.id);
    }
  }
  if (value.currentModuleId && !moduleIds.has(value.currentModuleId)) valid = false;
  return valid;
}

function validateTutorMasteryEntry(value, path, unknown) {
  if (!isRecord(value)) return false;
  const keys = new Set([
    "key", "subjectArea", "concept", "status", "lastOutcome", "attempts",
    "correct", "independentCorrect", "partial", "incorrect", "streak",
    "questionHistory", "firstSeenAt", "lastSeenAt", "reviewDueAt",
  ]);
  const boundedCount = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
  let valid = hasOnlyKeys(value, keys, path, unknown)
    && isTextValue(value.key, 60, 1)
    && isEnumValue(value.subjectArea, TUTOR_SUBJECTS)
    && isTextValue(value.concept, 150, 1)
    && isEnumValue(value.status, new Set(["introduced", "developing", "needs-practice", "secure"]))
    && isEnumValue(value.lastOutcome, new Set(["correct", "partial", "incorrect"]))
    && boundedCount(value.attempts, 999)
    && boundedCount(value.correct, 999)
    && boundedCount(value.independentCorrect, 999)
    && boundedCount(value.partial, 999)
    && boundedCount(value.incorrect, 999)
    && boundedCount(value.streak, 99)
    && Array.isArray(value.questionHistory) && value.questionHistory.length <= 12
    && (value.firstSeenAt === null || isTimestamp(value.firstSeenAt))
    && (value.lastSeenAt === null || isTimestamp(value.lastSeenAt))
    && (value.reviewDueAt === null || isTimestamp(value.reviewDueAt));
  if (!Array.isArray(value.questionHistory)) return false;
  const questionKeys = new Set(["key", "outcome", "independent", "seenAt"]);
  for (const [index, question] of value.questionHistory.entries()) {
    const questionPath = path + ".questionHistory[" + index + "]";
    if (!hasOnlyKeys(question, questionKeys, questionPath, unknown)
      || !isTextValue(question.key, 48, 1)
      || !isEnumValue(question.outcome, new Set(["correct", "partial", "incorrect"]))
      || !isBool(question.independent)
      || !(question.seenAt === null || isTimestamp(question.seenAt))) valid = false;
  }
  return valid;
}

function validateTutorSnapshot(value, path, unknown) {
  if (!isRecord(value)) return false;
  const keys = new Set([
    "active", "topic", "completedTurns", "startedAt", "lastActivityAt",
    "subjectArea", "learnerLevel", "lessonGoal", "currentConcept", "assessedConcept",
    "independentCheck", "pathRequest", "diagnosticRequest", "diagnostic",
    "misconceptions", "repairRequest", "repairTarget", "learningPath",
    "masteryLedger", "masterySeen", "understanding", "lastCheck",
    "misconception", "nextStep", "evidence",
  ]);
  let valid = hasOnlyKeys(value, keys, path, unknown)
    && isBool(value.active)
    && isTextValue(value.topic, 100)
    && Number.isSafeInteger(value.completedTurns) && value.completedTurns >= 0 && value.completedTurns <= 500
    && (value.startedAt === null || isTimestamp(value.startedAt))
    && (value.lastActivityAt === null || isTimestamp(value.lastActivityAt))
    && isEnumValue(value.subjectArea, TUTOR_SUBJECTS)
    && isEnumValue(value.learnerLevel, TUTOR_LEVELS)
    && isTextValue(value.lessonGoal, 180)
    && isTextValue(value.currentConcept, 150)
    && isTextValue(value.assessedConcept, 150)
    && isBool(value.independentCheck)
    && isBool(value.pathRequest)
    && isBool(value.diagnosticRequest)
    && isBool(value.repairRequest)
    && (value.diagnostic === null || validateTutorDiagnostic(value.diagnostic, path + ".diagnostic", unknown))
    && Array.isArray(value.misconceptions) && value.misconceptions.length <= 8
    && (value.repairTarget === null || validateTutorMisconception(value.repairTarget, path + ".repairTarget", unknown))
    && (value.learningPath === null || validateTutorLearningPath(value.learningPath, path + ".learningPath", unknown))
    && Array.isArray(value.masteryLedger) && value.masteryLedger.length <= 24
    && Array.isArray(value.masterySeen) && value.masterySeen.length <= 32
    && value.masterySeen.every(item => isTextValue(item, 48))
    && isEnumValue(value.understanding, new Set(["unassessed", "emerging", "developing", "secure"]))
    && isEnumValue(value.lastCheck, new Set(["not_assessed", "correct", "partial", "incorrect", "retry"]))
    && isTextValue(value.misconception, 180)
    && isTextValue(value.nextStep, 160)
    && isTextValue(value.evidence, 160);
  if (Array.isArray(value.misconceptions)) {
    const seen = new Set();
    for (const [index, item] of value.misconceptions.entries()) {
      const itemPath = path + ".misconceptions[" + index + "]";
      if (!validateTutorMisconception(item, itemPath, unknown)) valid = false;
      else {
        const key = item.concept.toLowerCase();
        if (seen.has(key)) valid = false;
        seen.add(key);
      }
    }
  }
  if (Array.isArray(value.masteryLedger)) {
    for (const [index, item] of value.masteryLedger.entries()) {
      if (!validateTutorMasteryEntry(item, path + ".masteryLedger[" + index + "]", unknown)) valid = false;
    }
  }
  return valid;
}

export function inspectAccountExportWorkspaceV1(value) {
  const unknownPaths = [];
  const invalidPaths = [];
  const validatedPaths = [];
  // Only present sections begin unverified. An absent optional workspace key
  // is not missing data from this snapshot; separate lifecycle source gates
  // decide whether other stores or providers are still outstanding.
  const unverifiedPaths = new Set([...KNOWN_UNVERIFIED_TOP_LEVEL].filter(key => Object.hasOwn(value, key)));
  let unknownPathCount = 0;

  const addPath = (list, path) => {
    if (list.length < MAX_REPORTED_PATHS) list.push(path);
  };
  const markValidated = path => {
    validatedPaths.push(path);
    unverifiedPaths.delete(path);
  };
  const invalid = path => addPath(invalidPaths, path);
  const unknown = path => {
    unknownPathCount += 1;
    addPath(unknownPaths, path);
  };
  const inspectRecordArray = (path, records, validateRecord, maximum = 10000) => {
    if (!Array.isArray(records) || records.length > maximum) return false;
    let valid = true;
    for (const record of records) {
      if (!validateRecord(record, path + "[]")) valid = false;
    }
    return valid;
  };
  const optional = (record, key, check) => !Object.hasOwn(record, key) || check(record[key]);

  if (!isRecord(value)) {
    return {
      schemaVersion: ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
      status: "partial",
      complete: false,
      validatedPaths: [],
      unverifiedPaths: ["workspace"],
      unknownPaths: [],
      unknownPathCount: 0,
      invalidPaths: ["workspace"],
      invalidPathCount: 1,
    };
  }

  for (const key of Object.keys(value)) {
    if (!TOP_LEVEL_KEYS.has(key)) unknown("state." + key);
  }

  const preferenceChecks = {
    lang: v => isString(v, 16, 2) && /^[a-z]{2,3}(?:-[A-Za-z]{2})?$/i.test(v),
    theme: v => v === "dark" || v === "light",
    tsize: v => ["S", "M", "L", "XL"].includes(v),
    sbMin: isBool,
    uiDefaultsVersion: isCount,
    tsMig: isBool,
    onboarded: isBool,
    lastDomain: v => isString(v, 80) && DOMAIN_IDS.has(v),
    sound: isBool,
    notificationsEnabled: isBool,
    notificationSound: isBool,
  };
  let preferencesValid = true;
  const preferenceKeys = new Set(Object.keys(preferenceChecks));
  for (const key of preferenceKeys) {
    if (Object.hasOwn(value, key) && !preferenceChecks[key](value[key])) {
      invalid(key);
      preferencesValid = false;
    }
  }
  for (const key of Object.keys(value)) {
    if (preferenceKeys.has(key) && typeof preferenceChecks[key] === "function") continue;
  }
  if (preferencesValid && [...preferenceKeys].some(key => Object.hasOwn(value, key))) {
    markValidated("preferences");
  } else {
    unverifiedPaths.add("preferences");
  }


  // Classic workspace writers are traced in classic/index.html. These records
  // are owner-scoped by the Classic local-storage namespace and are handed to
  // the authenticated export preview as a current-device snapshot. This
  // validates their exact structure; it does not cryptographically attest
  // browser storage provenance or turn the broader archive into a complete one.
  const classicCategories = new Set([
    "math", "science", "tech", "humanities", "language", "health", "business",
    "arts", "emerging", "social", "university", "early", "agriculture", "law",
    "vocational", "making",
  ]);
  const classicScreenCategories = new Set(["educational", "creative", "social", "recreational"]);
  const classicTally = (entry, path) => hasOnlyKeys(entry, new Set(["attempted", "correct"]), path, unknown)
    && isCount(entry.attempted) && entry.attempted <= 1_000_000
    && isCount(entry.correct) && entry.correct <= entry.attempted;
  const classicSkillMap = (entry, path) => {
    if (!isRecord(entry) || Object.keys(entry).length > 100) return false;
    let valid = true;
    for (const [skill, tally] of Object.entries(entry)) {
      if (!/^[a-z0-9_-]{1,80}$/i.test(skill) || !classicTally(tally, path + "." + skill)) valid = false;
    }
    return valid;
  };
  const classicQuiz = (entry, path) => {
    const keys = new Set(["id", "d", "sc", "tot", "pct", "goalId", "categories", "skills"]);
    return hasOnlyKeys(entry, keys, path, unknown)
      && isString(entry.id, 100, 1)
      && isString(entry.d, 80)
      && isCount(entry.sc) && isCount(entry.tot) && entry.tot >= 1 && entry.tot <= 20 && entry.sc <= entry.tot
      && isPercent(entry.pct)
      && isString(entry.goalId, 100)
      && Array.isArray(entry.categories) && entry.categories.length <= classicCategories.size
      && entry.categories.every(category => classicCategories.has(category))
      && classicSkillMap(entry.skills, path + ".skills");
  };

  if (Object.hasOwn(value, "saved")) {
    const valid = Array.isArray(value.saved) && value.saved.length <= 2000
      && value.saved.every(id => isString(id, 180, 1) && /^[A-Za-z0-9._:-]+$/.test(id));
    if (valid) markValidated("saved");
    else { invalid("saved"); unverifiedPaths.add("saved"); }
  }
  if (Object.hasOwn(value, "goals")) {
    const goalKeys = new Set([
      "id", "n", "s", "w", "p", "why", "weeklyMinutes", "sessionsPerWeek",
      "starter", "skill", "evidence", "targetWeeks",
    ]);
    const valid = inspectRecordArray("goals", value.goals, (goal, path) =>
      isRecord(goal)
        && hasOnlyKeys(goal, goalKeys, path, unknown)
        && isString(goal.id, 100, 1)
        && isString(goal.n, 120, 1)
        && isString(goal.s, 120, 1)
        && Number.isSafeInteger(goal.w) && goal.w >= 1 && goal.w <= 260
        && isPercent(goal.p)
        && isString(goal.why, 3000)
        && Number.isSafeInteger(goal.weeklyMinutes) && goal.weeklyMinutes >= 1 && goal.weeklyMinutes <= 10080
        && optional(goal, "sessionsPerWeek", v => Number.isSafeInteger(v) && v >= 1 && v <= 14)
        && optional(goal, "starter", isBool)
        && optional(goal, "targetWeeks", v => Number.isSafeInteger(v) && v >= 1 && v <= 260)
        && optional(goal, "skill", v => classicSkillMap(v, path + ".skill"))
        && optional(goal, "evidence", v => classicTally(v, path + ".evidence")),
    100);
    if (valid) markValidated("goals");
    else { invalid("goals"); unverifiedPaths.add("goals"); }
  }
  if (Object.hasOwn(value, "portfolio")) {
    const revisionKeys = new Set(["date", "description", "feedback"]);
    const itemKeys = new Set(["id", "t", "c", "desc", "d", "v", "status", "revisions", "ic"]);
    const valid = inspectRecordArray("portfolio", value.portfolio, (item, path) => {
      if (!isRecord(item)) return false;
      const known = hasOnlyKeys(item, itemKeys, path, unknown);
      const revisionsValid = optional(item, "revisions", revisions =>
        Array.isArray(revisions) && revisions.length <= 100 && revisions.every((revision, index) =>
          isRecord(revision)
            && hasOnlyKeys(revision, revisionKeys, path + ".revisions[" + index + "]", unknown)
            && isString(revision.date, 64, 1)
            && Number.isFinite(Date.parse(revision.date))
            && isString(revision.description, 7000)
            && isString(revision.feedback, 5000)
        ));
      return known
        && isString(item.id, 100, 1)
        && isString(item.t, 160, 1)
        && isString(item.c, 160, 1)
        && isString(item.desc, 7000)
        && isString(item.d, 80)
        && isString(item.v, 160)
        && ["draft", "submitted", "resubmitted"].includes(item.status)
        && optional(item, "ic", v => isString(v, 60))
        && revisionsValid;
    }, 100);
    if (valid) markValidated("portfolio");
    else { invalid("portfolio"); unverifiedPaths.add("portfolio"); }
  }
  if (Object.hasOwn(value, "journal")) {
    const valid = inspectRecordArray("journal", value.journal, (entry, path) =>
      isRecord(entry)
        && hasOnlyKeys(entry, new Set(["d", "t"]), path, unknown)
        && isString(entry.d, 80)
        && isString(entry.t, MAX_WORKSPACE_TEXT_LENGTH),
    30);
    if (valid) markValidated("journal");
    else { invalid("journal"); unverifiedPaths.add("journal"); }
  }
  if (Object.hasOwn(value, "moods")) {
    const valid = Array.isArray(value.moods) && value.moods.length <= 7
      && value.moods.every(score => Number.isSafeInteger(score) && score >= 0 && score <= 4);
    if (valid) markValidated("moods");
    else { invalid("moods"); unverifiedPaths.add("moods"); }
  }
  if (Object.hasOwn(value, "quizHist")) {
    const valid = inspectRecordArray("quizHist", value.quizHist, classicQuiz, 20);
    if (valid) markValidated("quizHist");
    else { invalid("quizHist"); unverifiedPaths.add("quizHist"); }
  }
  for (const [key, maximum] of [["st", 1_000_000_000], ["lim", 1440]]) {
    if (!Object.hasOwn(value, key)) continue;
    const expected = classicScreenCategories;
    const valid = hasOnlyKeys(value[key], expected, key, unknown)
      && [...expected].every(category => Number.isSafeInteger(value[key][category])
        && value[key][category] >= 0
        && value[key][category] <= maximum);
    if (valid) markValidated(key);
    else { invalid(key); unverifiedPaths.add(key); }
  }
  if (Object.hasOwn(value, "sess")) {
    const valid = inspectRecordArray("sess", value.sess, (session, path) =>
      isRecord(session)
        && hasOnlyKeys(session, new Set(["c", "t", "d"]), path, unknown)
        && classicScreenCategories.has(session.c)
        && isString(session.t, 40, 1) && /^\d+m \d+s$/.test(session.t)
        && isString(session.d, 80, 1),
    12);
    if (valid) markValidated("sess");
    else { invalid("sess"); unverifiedPaths.add("sess"); }
  }
  if (Object.hasOwn(value, "week")) {
    const valid = Array.isArray(value.week) && value.week.length === 7
      && value.week.every(minutes => Number.isSafeInteger(minutes) && minutes >= 0 && minutes <= 300);
    if (valid) markValidated("week");
    else { invalid("week"); unverifiedPaths.add("week"); }
  }
  if (Object.hasOwn(value, "settings")) {
    const settingKeys = new Set(["pers", "share", "cloudSync", "remind", "reco", "break"]);
    const valid = hasOnlyKeys(value.settings, settingKeys, "settings", unknown)
      && Object.keys(value.settings).length === settingKeys.size
      && [...settingKeys].every(key => value.settings[key] === 0 || value.settings[key] === 1);
    if (valid) markValidated("settings");
    else { invalid("settings"); unverifiedPaths.add("settings"); }
  }
  if (Object.hasOwn(value, "recSeed")) {
    if (Number.isSafeInteger(value.recSeed) && value.recSeed >= 0 && value.recSeed <= 1_000_000_000) {
      markValidated("recSeed");
    } else { invalid("recSeed"); unverifiedPaths.add("recSeed"); }
  }
  if (Object.hasOwn(value, "usage")) {
    const usage = value.usage;
    const valid = hasOnlyKeys(usage, new Set(["date", "count"]), "usage", unknown)
      && isString(usage.date, 80)
      && (usage.date === "" || Number.isFinite(Date.parse(usage.date)))
      && isCount(usage.count);
    if (valid) markValidated("usage");
    else { invalid("usage"); unverifiedPaths.add("usage"); }
  }
  if (Object.hasOwn(value, "handoffs")) {
    const handoffKeys = new Set(["id", "createdAt", "goal", "plan", "evidence", "recentPractice", "portfolio"]);
    const valid = inspectRecordArray("handoffs", value.handoffs, (handoff, path) => {
      if (!isRecord(handoff) || !hasOnlyKeys(handoff, handoffKeys, path, unknown)) return false;
      const goalValid = hasOnlyKeys(handoff.goal, new Set(["title", "subject", "reason"]), path + ".goal", unknown)
        && isString(handoff.goal.title, 120, 1)
        && isString(handoff.goal.subject, 160)
        && isString(handoff.goal.reason, 3000);
      const planValid = hasOnlyKeys(handoff.plan, new Set(["targetWeeks", "weeklyMinutes", "sessionsPerWeek"]), path + ".plan", unknown)
        && Number.isSafeInteger(handoff.plan.targetWeeks) && handoff.plan.targetWeeks >= 1 && handoff.plan.targetWeeks <= 260
        && Number.isSafeInteger(handoff.plan.weeklyMinutes) && handoff.plan.weeklyMinutes >= 1 && handoff.plan.weeklyMinutes <= 10080
        && Number.isSafeInteger(handoff.plan.sessionsPerWeek) && handoff.plan.sessionsPerWeek >= 1 && handoff.plan.sessionsPerWeek <= 14;
      const practiceValid = Array.isArray(handoff.recentPractice) && handoff.recentPractice.length <= 5
        && handoff.recentPractice.every((practice, index) => classicQuiz(practice, path + ".recentPractice[" + index + "]"));
      const portfolioValid = Array.isArray(handoff.portfolio) && handoff.portfolio.length <= 100
        && handoff.portfolio.every((item, index) =>
          isRecord(item)
            && hasOnlyKeys(item, new Set(["title", "description", "status"]), path + ".portfolio[" + index + "]", unknown)
            && isString(item.title, 160, 1)
            && isString(item.description, 7000)
            && isString(item.status, 120)
        );
      return isString(handoff.id, 100, 1)
        && isString(handoff.createdAt, 64, 1) && Number.isFinite(Date.parse(handoff.createdAt))
        && goalValid && planValid
        && classicTally(handoff.evidence, path + ".evidence")
        && practiceValid && portfolioValid;
    }, 20);
    if (valid) markValidated("handoffs");
    else { invalid("handoffs"); unverifiedPaths.add("handoffs"); }
  }
  if (Object.hasOwn(value, "events")) {
    const eventKeys = new Set([
      "id", "type", "at", "goalId", "handoffId", "quizId", "score",
      "portfolioId", "category", "seconds", "intent", "mode", "provider",
      "title", "model",
    ]);
    const valid = inspectRecordArray("events", value.events, (event, path) =>
      isRecord(event)
        && hasOnlyKeys(event, eventKeys, path, unknown)
        && isString(event.id, 100, 1)
        && isString(event.type, 80, 1)
        && isString(event.at, 64, 1) && Number.isFinite(Date.parse(event.at))
        && optional(event, "goalId", v => isString(v, 100))
        && optional(event, "handoffId", v => isString(v, 100))
        && optional(event, "quizId", v => isString(v, 100))
        && optional(event, "score", isPercent)
        && optional(event, "portfolioId", v => isString(v, 100))
        && optional(event, "category", v => classicScreenCategories.has(v) || classicCategories.has(v))
        && optional(event, "seconds", v => isCount(v) && v <= 10_000_000)
        && optional(event, "intent", v => isString(v, 60))
        && optional(event, "mode", v => isString(v, 60))
        && optional(event, "provider", v => isString(v, 80))
        && optional(event, "title", v => isString(v, 140))
        && optional(event, "model", v => isString(v, 80)),
    200);
    if (valid) markValidated("events");
    else { invalid("events"); unverifiedPaths.add("events"); }
  }

  // These fixed selectors are SPA navigation state, not learner records.
  // Validate their exact page/tab vocabularies instead of treating them as
  // arbitrary workspace JSON.
  if (Object.hasOwn(value, "route")) {
    if (isEnumValue(value.route, APP_ROUTES)) markValidated("route");
    else invalid("route");
  } else {
    markValidated("route");
  }
  if (Object.hasOwn(value, "routeParam")) {
    if (value.routeParam === null || DOMAIN_IDS.has(value.routeParam)) markValidated("routeParam");
    else invalid("routeParam");
  } else {
    markValidated("routeParam");
  }
  if (Object.hasOwn(value, "discoverGroup")) {
    if (Number.isInteger(value.discoverGroup) && value.discoverGroup >= 0 && value.discoverGroup <= 7) {
      markValidated("discoverGroup");
    } else invalid("discoverGroup");
  } else {
    markValidated("discoverGroup");
  }
  if (Object.hasOwn(value, "pfTab")) {
    if (isEnumValue(value.pfTab, PORTFOLIO_TABS)) markValidated("pfTab");
    else invalid("pfTab");
  } else {
    markValidated("pfTab");
  }
  if (Object.hasOwn(value, "settingsTab")) {
    if (isEnumValue(value.settingsTab, SETTINGS_TABS)) markValidated("settingsTab");
    else invalid("settingsTab");
  } else {
    markValidated("settingsTab");
  }
  if (Object.hasOwn(value, "chatAuto")) {
    if (isBool(value.chatAuto)) markValidated("chatAuto");
    else invalid("chatAuto");
  } else {
    markValidated("chatAuto");
  }
  if (Object.hasOwn(value, "cloudSavedAt")) {
    if (isTimestamp(value.cloudSavedAt)) markValidated("cloudSavedAt");
    else invalid("cloudSavedAt");
  } else {
    markValidated("cloudSavedAt");
  }

  if (Object.hasOwn(value, "domains")) {
    const valid = Array.isArray(value.domains)
      && value.domains.length <= DOMAIN_IDS.size
      && value.domains.every(id => DOMAIN_IDS.has(id))
      && new Set(value.domains).size === value.domains.length;
    if (valid) markValidated("domains");
    else invalid("domains");
  }

  // Top-level billing is the pricing-page cycle selector, not the
  // authoritative account entitlement (the duplicated user.billing field is
  // removed by the core and represented by the separate entitlement source).
  if (Object.hasOwn(value, "notifications")) {
    const notificationTypes = new Set([
      "welcome", "sync", "import", "importSubmitted", "importAccepted",
      "importChanges", "plan", "assess", "learn", "focus", "quota",
    ]);
    const ids = new Set();
    const valid = Array.isArray(value.notifications)
      && value.notifications.length <= 50
      && value.notifications.every((item, index) => {
        const path = "notifications[" + index + "]";
        if (!isRecord(item)
          || !hasOnlyKeys(item, new Set(["id", "type", "text", "at", "read"]), path, unknown)
          || !isString(item.id, 180, 1)
          || ids.has(item.id)
          || !notificationTypes.has(item.type)
          || !isString(item.text, 2000, 1)
          || !isTimestamp(item.at)
          || !isBool(item.read)) return false;
        ids.add(item.id);
        return true;
      });
    if (valid) markValidated("notifications");
    else {
      invalid("notifications");
      unverifiedPaths.add("notifications");
    }
  }

  if (Object.hasOwn(value, "personalization")) {
    const item = value.personalization;
    const valid = hasOnlyKeys(item, new Set([
      "version", "enabled", "responseStyle", "explanationDetail", "exampleStyle",
    ]), "personalization", unknown)
      && item.version === 1
      && isBool(item.enabled)
      && isEnumValue(item.responseStyle, new Set([
        "adaptive", "direct_answer", "worked_solution", "guided_practice",
      ]))
      && isEnumValue(item.explanationDetail, new Set(["concise", "balanced", "detailed"]))
      && isEnumValue(item.exampleStyle, new Set(["mixed", "practical", "conceptual"]));
    if (valid) markValidated("personalization");
    else invalid("personalization");
  } else {
    // Parent-managed child workspaces deliberately omit personal tutor preferences.
    markValidated("personalization");
  }

  if (Object.hasOwn(value, "bookings")) {
    const valid = Array.isArray(value.bookings)
      && value.bookings.length <= 2000
      && value.bookings.every((booking, index) =>
        isRecord(booking)
          && hasOnlyKeys(booking, new Set([
            "id", "person", "role", "service", "date", "time", "tz", "note", "at", "cancelled",
          ]), "bookings[" + index + "]", unknown)
          && isString(booking.id, 180, 1)
          && isString(booking.person, 160, 1)
          && isString(booking.role, 120, 1)
          && (booking.service === 30 || booking.service === 60)
          && isDateKey(booking.date)
          && typeof booking.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(booking.time)
          && isString(booking.tz, 80, 1)
          && isString(booking.note, 300)
          && isTimestamp(booking.at)
          && optional(booking, "cancelled", isBool));
    if (valid) markValidated("bookings");
    else {
      invalid("bookings");
      unverifiedPaths.add("bookings");
    }
  }

  if (Object.hasOwn(value, "audit")) {
    const valid = Array.isArray(value.audit)
      && value.audit.length <= 60
      && value.audit.every((entry, index) =>
        isRecord(entry)
          && hasOnlyKeys(entry, new Set(["at", "text", "kind", "by"]), "audit[" + index + "]", unknown)
          && isTimestamp(entry.at)
          && isString(entry.text, 12000)
          && isString(entry.kind, 80)
          && isString(entry.by, 160));
    if (valid) markValidated("audit");
    else {
      invalid("audit");
      unverifiedPaths.add("audit");
    }
  }

  if (Object.hasOwn(value, "connections")) {
    if (isRecord(value.connections) && Object.keys(value.connections).length === 0) {
      markValidated("connections");
    } else {
      invalid("connections");
      unverifiedPaths.add("connections");
    }
  }
  if (Object.hasOwn(value, "chats")) {
    if (isRecord(value.chats) && Object.keys(value.chats).length === 0) {
      markValidated("chats");
    } else {
      invalid("chats");
      unverifiedPaths.add("chats");
    }
  }

  if (Object.hasOwn(value, "queue")) {
    const queueStatuses = new Set(["pending", "review", "accepted", "rejected", "changes"]);
    const queueValid = Array.isArray(value.queue)
      && value.queue.length <= 2000
      && value.queue.every((entry, index) => {
        const path = "queue[" + index + "]";
        if (!isRecord(entry)) return false;
        const known = hasOnlyKeys(entry, new Set([
          "id", "fileName", "contributor", "email", "at", "status", "priority",
          "rows", "note", "linkHealth", "decidedAt",
        ]), path, unknown);
        const rowsValid = Array.isArray(entry.rows)
          && entry.rows.length <= 10000
          && entry.rows.every((row, rowIndex) =>
            isRecord(row)
              && hasOnlyKeys(row, new Set([
                "id", "domain", "name", "url", "desc", "cats", "access", "level", "search", "contributor",
              ]), path + ".rows[" + rowIndex + "]", unknown)
              && isString(row.id, 180, 1)
              && isEnumValue(row.domain, DOMAIN_IDS)
              && isString(row.name, 5000, 1)
              && safeUrl(row.url)
              && isString(row.desc, 20000)
              && Array.isArray(row.cats) && row.cats.length <= 100
              && row.cats.every(category => isString(category, 80, 1) && category === category.toUpperCase())
              && isEnumValue(row.access, new Set(["open", "free", "freemium", "paid"]))
              && isEnumValue(row.level, new Set(["all", "int", "adv"]))
              && isString(row.search, 25000)
              && optional(row, "contributor", v => isString(v, 160)));
        return known
          && isString(entry.id, 180, 1)
          && isString(entry.fileName, 240, 1)
          && isString(entry.contributor, 160, 1)
          && isString(entry.email, 254)
          && isTimestamp(entry.at)
          && queueStatuses.has(entry.status)
          && isBool(entry.priority)
          && rowsValid
          && isString(entry.note, 12000)
          && /^\d{1,5}\/\d{1,5}$/.test(entry.linkHealth)
          && optional(entry, "decidedAt", isTimestamp);
      });
    if (queueValid) markValidated("queue");
    else {
      invalid("queue");
      unverifiedPaths.add("queue");
    }
  }

  if (Object.hasOwn(value, "chat")) {
    if (Array.isArray(value.chat) && value.chat.length === 0) markValidated("chat");
    else {
      invalid("chat");
      unverifiedPaths.add("chat");
    }
  }

  if (Object.hasOwn(value, "accounts")) {
    if (isRecord(value.accounts) && Object.keys(value.accounts).length === 0) markValidated("accounts");
    else {
      invalid("accounts");
      unverifiedPaths.add("accounts");
    }
  }

  if (Object.hasOwn(value, "billing")) {
    if (value.billing === "monthly" || value.billing === "yearly") {
      markValidated("billing");
    } else {
      invalid("billing");
    }
  } else {
    markValidated("billing");
  }

  // The SPA currently forces the translation provider to the local phrasebook.
  // The recursive core projection removes provider/API keys before validation.
  if (Object.hasOwn(value, "provider")) {
    const provider = value.provider;
    const valid = hasOnlyKeys(provider, new Set(["name"]), "provider", unknown)
      && provider.name === "none";
    if (valid) markValidated("provider");
    else invalid("provider");
  } else {
    markValidated("provider");
  }

  // Referral ledgers and pending incoming referrers are removed by the core.
  // Only the bounded local invite-code field is retained in this workspace.
  if (Object.hasOwn(value, "referral")) {
    const referral = value.referral;
    const valid = hasOnlyKeys(referral, new Set(["code"]), "referral", unknown)
      && isString(referral.code, 40)
      && (referral.code === "" || /^[A-Za-z0-9._-]{2,40}$/.test(referral.code));
    if (valid) markValidated("referral");
    else invalid("referral");
  } else {
    markValidated("referral");
  }

  if (Object.hasOwn(value, "prompts")) {
    const item = value.prompts;
    const valid = hasOnlyKeys(item, new Set(["day", "used"]), "prompts", unknown)
      && (item.day === "" || isDateKey(item.day))
      && isCount(item.used);
    if (valid) markValidated("prompts");
    else invalid("prompts");
  }

  if (Object.hasOwn(value, "preview")) {
    const item = value.preview;
    const valid = hasOnlyKeys(item, new Set(["used", "ended"]), "preview", unknown)
      && isBool(item.used) && isBool(item.ended);
    if (valid) markValidated("preview");
    else invalid("preview");
  }

  if (Object.hasOwn(value, "session")) {
    const item = value.session;
    const valid = hasOnlyKeys(item, new Set(["remember"]), "session", unknown) && isBool(item.remember);
    if (valid) markValidated("session");
    else invalid("session");
  }

  if (Object.hasOwn(value, "focus")) {
    const item = value.focus;
    let valid = hasOnlyKeys(item, new Set(["day", "sessions"]), "focus", unknown)
      && (item.day === "" || isDateKey(item.day))
      && isRecord(item.sessions);
    if (valid) {
      for (const [day, count] of Object.entries(item.sessions)) {
        if (!isDateKey(day) || !isCount(count) || count > 1000000) {
          valid = false;
          break;
        }
      }
    }
    if (valid) markValidated("focus");
    else invalid("focus");
  }

  if (Object.hasOwn(value, "wellbeing")) {
    const item = value.wellbeing;
    let valid = hasOnlyKeys(item, new Set(["moods", "sleepHabits", "breathSessions", "winddowns"]), "wellbeing", unknown);
    if (valid && Object.hasOwn(item, "moods")) {
      valid = Array.isArray(item.moods) && item.moods.length <= 60
        && item.moods.every(mood => hasOnlyKeys(mood, new Set(["at", "s", "note"]), "wellbeing.moods[]", unknown)
          && isTimestamp(mood.at)
          && Number.isInteger(mood.s) && mood.s >= 1 && mood.s <= 5
          && isString(mood.note, 400));
    }
    if (valid && Object.hasOwn(item, "sleepHabits")) {
      valid = Array.isArray(item.sleepHabits) && item.sleepHabits.length <= 8
        && item.sleepHabits.every(index => Number.isInteger(index) && index >= 0 && index <= 7)
        && new Set(item.sleepHabits).size === item.sleepHabits.length;
    }
    if (valid && Object.hasOwn(item, "breathSessions")) valid = isCount(item.breathSessions);
    if (valid && Object.hasOwn(item, "winddowns")) valid = isCount(item.winddowns);
    if (valid) markValidated("wellbeing");
    else invalid("wellbeing");
  }

  if (Object.hasOwn(value, "arcade")) {
    const item = value.arcade;
    let valid = isRecord(item);
    if (valid) {
      for (const [game, record] of Object.entries(item)) {
        if (!["math", "matrix", "word"].includes(game)
          || !hasOnlyKeys(record, new Set(["best", "stars"]), "arcade." + game, unknown)
          || !Array.isArray(record.best) || record.best.length !== 10
          || !record.best.every(isCount)
          || !Array.isArray(record.stars) || record.stars.length !== 10
          || !record.stars.every(star => Number.isInteger(star) && star >= 0 && star <= 3)) {
          valid = false;
          break;
        }
      }
    }
    if (valid) markValidated("arcade");
    else invalid("arcade");
  }

  if (Object.hasOwn(value, "mastery")) {
    const item = value.mastery;
    const valid = hasOnlyKeys(item, new Set(["mb", "mm", "ws", "awardedAt", "amount"]), "mastery", unknown)
      && isBool(item.mb) && isBool(item.mm) && isBool(item.ws)
      && (item.awardedAt === null || isTimestamp(item.awardedAt))
      && isCount(item.amount);
    if (valid) markValidated("mastery");
    else invalid("mastery");
  }

  if (Object.hasOwn(value, "bonus")) {
    if (isCount(value.bonus)) markValidated("bonus");
    else invalid("bonus");
  }

  if (Object.hasOwn(value, "space")) {
    const item = value.space;
    const valid = hasOnlyKeys(item, new Set(["autoTr", "groups"]), "space", unknown)
      && isBool(item.autoTr)
      && (!Object.hasOwn(item, "groups") || (isRecord(item.groups) && Object.keys(item.groups).length === 0));
    if (valid) {
      markValidated("space.autoTr");
      markValidated("space");
    } else {
      invalid("space");
      unverifiedPaths.add("space");
    }
  } else {
    // Parent-managed snapshots may intentionally omit this optional preference.
    markValidated("space");
    markValidated("space.autoTr");
  }

  if (Object.hasOwn(value, "askThreads")) {
    const threadKeys = new Set(["id", "title", "messages", "tutor", "createdAt", "updatedAt"]);
    const collectionShape = Array.isArray(value.askThreads) && value.askThreads.length <= 2000;
    let allThreadsValid = collectionShape;
    let allMessagesValid = collectionShape;
    let allTutorsValid = collectionShape;
    const valid = inspectRecordArray("askThreads", value.askThreads, (thread, threadPath) => {
      if (!isRecord(thread)) {
        allThreadsValid = false;
        allMessagesValid = false;
        allTutorsValid = false;
        return false;
      }
      const knownThread = hasOnlyKeys(thread, threadKeys, threadPath, unknown);
      const metadataValid = isString(thread.id, 180, 1)
        && isString(thread.title, 80)
        && isTimestamp(thread.createdAt)
        && isTimestamp(thread.updatedAt);
      const tutorValid = Object.hasOwn(thread, "tutor")
        && validateTutorSnapshot(thread.tutor, threadPath + ".tutor", unknown);
      let messagesValid = Array.isArray(thread.messages) && thread.messages.length <= 5000;
      if (messagesValid) {
        for (const [index, message] of thread.messages.entries()) {
          const messagePath = threadPath + ".messages[" + index + "]";
          if (!isRecord(message)) {
            messagesValid = false;
            invalid(messagePath);
            continue;
          }
          if (message.role === "user") {
            const knownMessage = hasOnlyKeys(message, new Set(["role", "text"]), messagePath, unknown);
            if (!knownMessage || !isString(message.text, 12000, 1)) {
              messagesValid = false;
              invalid(messagePath);
            }
          } else if (message.role === "assistant") {
            const knownMessage = hasOnlyKeys(message,
              new Set(["role", "lead", "steps", "why", "sources"]), messagePath, unknown);
            const leadValid = optional(message, "lead", v => isString(v, 30000));
            const stepsValid = optional(message, "steps", v => Array.isArray(v)
              && v.length <= 30 && v.every(step => isString(step, 1200)));
            const whyValid = optional(message, "why", v => isString(v, 1200));
            let sourcesValid = true;
            if (Object.hasOwn(message, "sources")) {
              sourcesValid = Array.isArray(message.sources) && message.sources.length <= 12
                && message.sources.every((source, sourceIndex) => {
                  const sourcePath = messagePath + ".sources[" + sourceIndex + "]";
                  if (!isRecord(source)) return false;
                  return hasOnlyKeys(source, new Set(["id", "name", "url"]), sourcePath, unknown)
                    && optional(source, "id", v => isString(v, 180, 1))
                    && optional(source, "name", v => isString(v, 160))
                    && optional(source, "url", safeUrl)
                    && ["id", "name", "url"].some(key => Object.hasOwn(source, key));
                });
            }
            const hasContent = (typeof message.lead === "string" && message.lead.length > 0)
              || (Array.isArray(message.steps) && message.steps.length > 0)
              || (Array.isArray(message.sources) && message.sources.length > 0);
            if (!knownMessage || !leadValid || !stepsValid || !whyValid || !sourcesValid || !hasContent) {
              messagesValid = false;
              invalid(messagePath);
            }
          } else {
            unknown(messagePath + ".role");
            messagesValid = false;
            invalid(messagePath);
          }
        }
      }
      if (!messagesValid) {
        allMessagesValid = false;
        invalid(threadPath + ".messages");
      }
      if (!tutorValid) {
        allTutorsValid = false;
        invalid(threadPath + ".tutor");
      }
      if (!knownThread || !metadataValid || !messagesValid || !tutorValid) {
        allThreadsValid = false;
      }
      return knownThread && metadataValid && messagesValid && tutorValid;
    }, 2000);

    // Report nested subpaths independently: a future message field must not
    // erase validation credit for a separately valid Tutor snapshot (and vice versa).
    if (allMessagesValid && collectionShape) markValidated("askThreads.messages");
    else unverifiedPaths.add("askThreads.messages");
    if (allTutorsValid && collectionShape) markValidated("askThreads.tutor");
    else unverifiedPaths.add("askThreads.tutor");

    if (valid && allThreadsValid) markValidated("askThreads");
    else {
      invalid("askThreads");
      unverifiedPaths.add("askThreads");
    }
  }

  if (Object.hasOwn(value, "activeAskThreadId")) {
    const valid = isString(value.activeAskThreadId, 180, 1)
      && Array.isArray(value.askThreads)
      && value.askThreads.some(thread => isRecord(thread) && thread.id === value.activeAskThreadId);
    if (valid) markValidated("activeAskThreadId");
    else {
      invalid("activeAskThreadId");
      unverifiedPaths.add("activeAskThreadId");
    }
  }

  if (Object.hasOwn(value, "tutor")) {
    if (validateTutorSnapshot(value.tutor, "tutor", unknown)) markValidated("tutor");
    else {
      invalid("tutor");
      unverifiedPaths.add("tutor");
    }
  }

  if (Object.hasOwn(value, "assess")) {
    const assessmentBankIds = new Set([
      "b_agri", "b_arts", "b_biz", "b_culinary", "b_design", "b_early",
      "b_emerging", "b_eng", "b_film", "b_fit", "b_game", "b_health",
      "b_human", "b_langcom", "b_law", "b_lead", "b_ling", "b_math",
      "b_music", "b_nat", "b_social", "b_space", "b_uni", "b_voca",
    ]);
    const assessment = value.assess;
    let valid = hasOnlyKeys(assessment, new Set(["done"]), "assess", unknown)
      && isRecord(assessment.done);
    if (isRecord(assessment) && isRecord(assessment.done)) {
      const recordKeys = new Set(["F", "A", "X", "best", "last"]);
      for (const [bankId, record] of Object.entries(assessment.done)) {
        const path = "assess.done." + bankId;
        if (!assessmentBankIds.has(bankId)) {
          unknown(path);
          valid = false;
          continue;
        }
        if (!isRecord(record)) {
          invalid(path);
          valid = false;
          continue;
        }
        const keysValid = hasOnlyKeys(record, recordKeys, path, unknown);
        const scoreKeys = ["F", "A", "X", "best"];
        let recordValid = keysValid
          && scoreKeys.some(key => Object.hasOwn(record, key))
          && optional(record, "last", isTimestamp);
        for (const key of scoreKeys) {
          if (Object.hasOwn(record, key)
            && (!Number.isInteger(record[key]) || record[key] < 0 || record[key] > 100)) {
            recordValid = false;
          }
        }
        if (!recordValid) {
          invalid(path);
          valid = false;
        }
      }
    }
    if (valid) {
      markValidated("assess.done");
      markValidated("assess");
    } else {
      invalid("assess");
      unverifiedPaths.add("assess.done");
      unverifiedPaths.add("assess");
    }
  }

  if (Object.hasOwn(value, "spell")) {
    const spell = value.spell;
    const spellLanguages = new Set(["en", "es", "fr", "de", "it", "pt", "ru", "tr", "ar", "zh", "ja", "ko", "hi", "sw"]);
    let valid = hasOnlyKeys(spell, new Set(["dict", "auto", "ignored"]), "spell", unknown)
      && isBool(spell.auto)
      && isRecord(spell.dict)
      && isRecord(spell.ignored);
    if (isRecord(spell) && isRecord(spell.dict)) {
      for (const [language, words] of Object.entries(spell.dict)) {
        const path = "spell.dict." + language;
        if (!spellLanguages.has(language)) {
          unknown(path);
          valid = false;
          continue;
        }
        if (!Array.isArray(words) || words.length > 10000
          || !words.every(word => isString(word, 24, 1)
            && word === word.toLowerCase()
            && !/[\\s\\u0000-\\u001f\\u007f]/u.test(word))) {
          invalid(path);
          valid = false;
        }
      }
    }
    if (isRecord(spell) && isRecord(spell.ignored)) {
      for (const [word, ignored] of Object.entries(spell.ignored)) {
        if (!isString(word, 24, 1) || word !== word.toLowerCase()
          || /[\\s\\u0000-\\u001f\\u007f]/u.test(word) || ignored !== true) {
          invalid("spell.ignored");
          valid = false;
        }
      }
      if (Object.keys(spell.ignored).length > 10000) {
        invalid("spell.ignored");
        valid = false;
      }
    }
    if (valid) markValidated("spell");
    else {
      invalid("spell");
      unverifiedPaths.add("spell");
    }
  }

  if (isRecord(value.user)) {
    const user = value.user;
    const userText = v => isString(v, MAX_WORKSPACE_TEXT_LENGTH);
    const profileKeys = new Set([
      "name", "displayName", "role", "avatar", "avatarData",
      "accountType", "ageBand", "supervisedLearner", "createdAt",
    ]);
    let profileValid = true;
    const roleValues = new Set(["student", "parent", "teacher", "professional", "researcher", "lifelong"]);
    const accountTypes = new Set([
      "parent_managed_child", "learner_minimum_age", "adult_role_minimum_age",
      "parent_guardian", "general_learner",
    ]);
    if (!hasOnlyKeys(user, new Set([
      "name", "displayName", "role", "avatar", "avatarData", "accountType",
      "ageBand", "supervisedLearner", "createdAt", "goals", "journal", "cvs",
      "saved", "history", "learning", "assessItems", "cv", "notes",
      "plan", "billing", "isAdmin", "email", "userId", "_ntMig",
    ]), "user", unknown)) profileValid = false;
    if (Object.hasOwn(user, "name") && !isString(user.name, 160, 1)) {
      invalid("user.name");
      profileValid = false;
    }
    if (Object.hasOwn(user, "displayName") && !isString(user.displayName, 160, 1)) {
      invalid("user.displayName");
      profileValid = false;
    }
    if (Object.hasOwn(user, "role") && !isEnumValue(user.role, roleValues)) {
      invalid("user.role");
      profileValid = false;
    }
    if (Object.hasOwn(user, "avatar")
      && (!Number.isInteger(user.avatar) || user.avatar < 0 || user.avatar >= 24)) {
      invalid("user.avatar");
      profileValid = false;
    }
    if (Object.hasOwn(user, "avatarData")) {
      const validAvatarData = user.avatarData === null
        || (isString(user.avatarData, 410000, 1)
          && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(user.avatarData)
          && (user.avatarData.split(",")[1].length % 4 === 0));
      if (!validAvatarData) {
        invalid("user.avatarData");
        profileValid = false;
      }
    }
    if (Object.hasOwn(user, "accountType") && !isEnumValue(user.accountType, accountTypes)) {
      invalid("user.accountType");
      profileValid = false;
    }
    if (Object.hasOwn(user, "ageBand") && !isString(user.ageBand, 48, 1)) {
      invalid("user.ageBand");
      profileValid = false;
    }
    if (Object.hasOwn(user, "supervisedLearner") && !isBool(user.supervisedLearner)) {
      invalid("user.supervisedLearner");
      profileValid = false;
    }
    if (Object.hasOwn(user, "createdAt") && !isTimestamp(user.createdAt)) {
      invalid("user.createdAt");
      profileValid = false;
    }
    // These account-control/credential fields must already have been projected
    // out by the core. Their authoritative values are in Auth/entitlements.
    for (const field of ["email", "userId", "isAdmin", "plan", "billing", "_ntMig"]) {
      if (Object.hasOwn(user, field)) {
        invalid("user." + field);
        profileValid = false;
      }
    }
    if (profileValid) markValidated("user.profile");
    else unverifiedPaths.add("user.profile");
    const userShortText = v => isString(v, 2048);
    const optionalUrl = v => isString(v, 2048) && (v === "" || safeUrl(v));

    if (Object.hasOwn(user, "goals")) {
      const goalKeys = new Set([
        "id", "text", "done", "at", "preset", "status", "priority",
        "target", "notes", "archived", "progress",
      ]);
      const valid = inspectRecordArray("user.goals", user.goals, (goal, path) => {
        if (!isRecord(goal)) return false;
        const known = hasOnlyKeys(goal, goalKeys, path, unknown);
        const typed = isString(goal.id, 180, 1)
          && userText(goal.text)
          && optional(goal, "done", isBool)
          && optional(goal, "at", isTimestamp)
          && optional(goal, "preset", v => v === null || isString(v, 120))
          && optional(goal, "status", v => ["active", "progress", "completed"].includes(v))
          && optional(goal, "priority", v => ["high", "med", "low"].includes(v))
          && optional(goal, "target", v => v === "" || isDateKey(v))
          && optional(goal, "notes", userText)
          && optional(goal, "archived", isBool)
          && optional(goal, "progress", isPercent);
        return known && typed;
      });
      if (valid) markValidated("user.goals");
      else {
        invalid("user.goals");
        unverifiedPaths.add("user.goals");
      }
    }

    if (Object.hasOwn(user, "learning")) {
      const learningKeys = new Set([
        "id", "kind", "refId", "name", "url", "note", "icon", "progress",
        "status", "sessions", "lastPractised", "note2", "_celebrated",
      ]);
      const valid = inspectRecordArray("user.learning", user.learning, (item, path) => {
        if (!isRecord(item)) return false;
        const known = hasOnlyKeys(item, learningKeys, path, unknown);
        const typed = isString(item.id, 180, 1)
          && ["db", "game", "web"].includes(item.kind)
          && optional(item, "refId", v => v === null || isString(v, 180, 1))
          && isString(item.name, 5000, 1)
          && optional(item, "url", optionalUrl)
          && optional(item, "note", userText)
          && optional(item, "icon", v => isString(v, 100))
          && optional(item, "progress", isPercent)
          && optional(item, "status", v => ["notStarted", "inProgress", "completed"].includes(v))
          && optional(item, "sessions", isCount)
          && optional(item, "lastPractised", isNullableTimestamp)
          && optional(item, "note2", userText)
          && optional(item, "_celebrated", isBool);
        return known && typed;
      });
      if (valid) markValidated("user.learning");
      else {
        invalid("user.learning");
        unverifiedPaths.add("user.learning");
      }
    }

    if (Object.hasOwn(user, "assessItems")) {
      const assessmentKeys = new Set([
        "id", "refId", "name", "url", "icon", "attempts", "best",
        "lastPractised", "progress",
      ]);
      const valid = inspectRecordArray("user.assessItems", user.assessItems, (item, path) => {
        if (!isRecord(item)) return false;
        const known = hasOnlyKeys(item, assessmentKeys, path, unknown);
        const typed = isString(item.id, 180, 1)
          && optional(item, "refId", v => v === null || isString(v, 180, 1))
          && isString(item.name, 5000, 1)
          && optional(item, "url", optionalUrl)
          && optional(item, "icon", v => isString(v, 100))
          && optional(item, "attempts", isCount)
          && optional(item, "best", v => v === null || isPercent(v))
          && optional(item, "lastPractised", isNullableTimestamp)
          && optional(item, "progress", isPercent);
        return known && typed;
      });
      if (valid) markValidated("user.assessItems");
      else {
        invalid("user.assessItems");
        unverifiedPaths.add("user.assessItems");
      }
    }

    if (Object.hasOwn(user, "cvs")) {
      const textCvKeys = new Set(["id", "title", "text", "at", "role"]);
      const valid = inspectRecordArray("user.cvs", user.cvs, (item, path) => {
        if (!isRecord(item)) return false;
        const known = hasOnlyKeys(item, textCvKeys, path, unknown);
        const typed = isString(item.id, 180, 1)
          && isString(item.title, 1000, 1)
          && userText(item.text)
          && optional(item, "at", isTimestamp)
          && optional(item, "role", v => isString(v, 120));
        return known && typed;
      }, 1000);
      if (valid) markValidated("user.cvs");
      else {
        invalid("user.cvs");
        unverifiedPaths.add("user.cvs");
      }
    }

    if (Object.hasOwn(user, "cv")) {
      const cv = user.cv;
      const profileKeys = new Set(["name", "headline", "location", "email", "site", "about"]);
      const sectionKeys = new Set([
        "experience", "education", "skills", "projects", "licenses",
        "languages", "volunteering", "publications", "honors",
      ]);
      const entryKeys = new Set(["id", "title", "org", "loc", "start", "end", "desc", "bullets", "links"]);
      let valid = hasOnlyKeys(cv, new Set(["profile", "sections", "order", "updated"]), "user.cv", unknown)
        && isRecord(cv.profile)
        && isRecord(cv.sections);
      if (isRecord(cv)) {
        if (isRecord(cv.profile)) {
          valid = hasOnlyKeys(cv.profile, profileKeys, "user.cv.profile", unknown) && valid;
          for (const field of Object.values(cv.profile)) {
            if (!userText(field)) valid = false;
          }
        }
        if (isRecord(cv.sections)) {
          for (const [section, rows] of Object.entries(cv.sections)) {
            if (!sectionKeys.has(section)) {
              unknown("user.cv.sections." + section);
              valid = false;
              continue;
            }
            const rowsValid = inspectRecordArray("user.cv.sections." + section, rows, (entry, path) => {
              if (!isRecord(entry)) return false;
              const known = hasOnlyKeys(entry, entryKeys, path, unknown);
              const typed = isString(entry.id, 180, 1)
                && isString(entry.title, MAX_WORKSPACE_TEXT_LENGTH)
                && optional(entry, "org", userText)
                && optional(entry, "loc", userText)
                && optional(entry, "start", userText)
                && optional(entry, "end", v => v === "__present" || userText(v))
                && optional(entry, "desc", userText)
                && optional(entry, "bullets", v => Array.isArray(v) && v.length <= 10000 && v.every(userText))
                && optional(entry, "links", v => Array.isArray(v) && v.length <= 10000 && v.every(userText));
              return known && typed;
            }, 5000);
            if (!rowsValid) valid = false;
          }
        }
        if (Object.hasOwn(cv, "order")) {
          const orderValid = Array.isArray(cv.order)
            && cv.order.length <= sectionKeys.size
            && cv.order.every((key, index) => sectionKeys.has(key) && cv.order.indexOf(key) === index);
          if (!orderValid) valid = false;
        }
        if (!optional(cv, "updated", isTimestamp)) valid = false;
      }
      if (valid) markValidated("user.cv");
      else {
        invalid("user.cv");
        unverifiedPaths.add("user.cv");
      }
    }

    if (Object.hasOwn(user, "notes")) {
      const notes = user.notes;
      const validEnvelope = hasOnlyKeys(notes, new Set(["folders", "notes"]), "user.notes", unknown)
        && Array.isArray(notes.folders)
        && Array.isArray(notes.notes);
      let valid = validEnvelope && notes.folders.length <= 1000 && notes.notes.length <= 10000;
      const folderIds = new Set();
      if (validEnvelope) {
        const folderValid = inspectRecordArray("user.notes.folders", notes.folders, (folder, path) => {
          if (!isRecord(folder)) return false;
          const known = hasOnlyKeys(folder, new Set(["id", "name"]), path, unknown);
          const typed = isString(folder.id, 180, 1)
            && isString(folder.name, 160, 1)
            && !folderIds.has(folder.id);
          if (typed) folderIds.add(folder.id);
          return known && typed;
        }, 1000);
        if (!folderValid) valid = false;
      }
      let noteContentValid = validEnvelope
        && Array.isArray(notes.notes)
        && notes.notes.length <= 10000
        && notes.notes.every(note => isRecord(note)
          && isString(note.html, MAX_WORKSPACE_TEXT_LENGTH)
          && isSafeNoteHtml(note.html));
      if (validEnvelope) {
        const noteKeys = new Set([
          "id", "folder", "title", "html", "tags", "pinned", "locked",
          "created", "updated", "deletedAt",
        ]);
        const noteValid = inspectRecordArray("user.notes.notes", notes.notes, (note, path) => {
          if (!isRecord(note)) return false;
          const known = hasOnlyKeys(note, noteKeys, path, unknown);
          const folderValid = isString(note.folder, 180)
            && (note.folder === "" || folderIds.has(note.folder));
          const tagsValid = Array.isArray(note.tags)
            && note.tags.length <= 200
            && note.tags.every(tag => isString(tag, 80, 1));
          const typed = isString(note.id, 180, 1)
            && folderValid
            && isString(note.title, 160)
            && isString(note.html, MAX_WORKSPACE_TEXT_LENGTH)
            && tagsValid
            && isBool(note.pinned)
            // A non-null lock object carries a password-derived salt/hash;
            // the core projection must remove it before this validator runs.
            && optional(note, "locked", value => value === null)
            && optional(note, "created", isTimestamp)
            && optional(note, "updated", isTimestamp)
            && optional(note, "deletedAt", isTimestamp);
          return known && typed;
        }, 10000);
        if (!noteValid) valid = false;
      }
      if (valid) markValidated("user.notes.structure");
      else invalid("user.notes");
      if (noteContentValid) {
        markValidated("user.notes.content");
      } else {
        invalid("user.notes.content");
        unverifiedPaths.add("user.notes.content");
      }
      if (valid && noteContentValid) markValidated("user.notes");
      else unverifiedPaths.add("user.notes");
    } else {
      // Notes are lazily initialized by the Portfolio editor. If no notes key
      // exists in this authenticated workspace snapshot, there is no note
      // collection present to validate or export.
      markValidated("user.notes.structure");
      markValidated("user.notes.content");
      markValidated("user.notes");
    }

    if (Object.hasOwn(user, "journal")) {
      const valid = inspectRecordArray("user.journal", user.journal, (entry, path) =>
        isRecord(entry)
          && hasOnlyKeys(entry, new Set(["at", "text"]), path, unknown)
          && optional(entry, "at", isTimestamp)
          && optional(entry, "text", userText),
      2000);
      if (valid) markValidated("user.journal");
      else {
        invalid("user.journal");
        unverifiedPaths.add("user.journal");
      }
    }

    if (Object.hasOwn(user, "saved")) {
      const valid = Array.isArray(user.saved)
        && user.saved.length <= 10000
        && user.saved.every(id => isString(id, 180, 1));
      if (valid) markValidated("user.saved");
      else invalid("user.saved");
    }
    if (Object.hasOwn(user, "history")) {
      const valid = Array.isArray(user.history)
        && user.history.length <= 60
        && user.history.every(row => hasOnlyKeys(row, new Set(["id", "name", "url", "at"]), "user.history[]", unknown)
          && isString(row.id, 180, 1)
          && isString(row.name, 240)
          && safeUrl(row.url)
          && isTimestamp(row.at));
      if (valid) markValidated("user.history");
      else invalid("user.history");
    }
    // Give the parent user object validation credit only when every present
    // child section has independently passed its versioned validator. The
    // hasOnlyKeys(user, ...) check above also ensures there are no unknown
    // top-level user fields. This is shape validation, not source attestation.
    const userChildChecks = [
      ["goals", "user.goals"],
      ["learning", "user.learning"],
      ["assessItems", "user.assessItems"],
      ["cvs", "user.cvs"],
      ["cv", "user.cv"],
      ["notes", "user.notes"],
      ["journal", "user.journal"],
      ["saved", "user.saved"],
      ["history", "user.history"],
    ];
    const userChildrenValid = userChildChecks.every(([field, path]) =>
      !Object.hasOwn(user, field) || validatedPaths.includes(path)
    );
    if (profileValid && userChildrenValid && validatedPaths.includes("user.profile")) {
      markValidated("user");
    } else {
      unverifiedPaths.add("user");
    }
  } else if (Object.hasOwn(value, "user") && value.user !== null) {
    invalid("user");
    unverifiedPaths.add("user");
  } else {
    // Identity/profile is exported through separate authenticated account sources.
    // An absent legacy nested user object is not missing workspace data.
    markValidated("user");
  }

  // Guest-saved resources are device-only and are intentionally excluded from
  // authenticated workspace exports until a device-side export handoff exists.
  if (Object.hasOwn(value, "guestSaved")) unverifiedPaths.add("guestSaved");
  const finalUnverifiedPaths = [...unverifiedPaths].sort();
  const complete = finalUnverifiedPaths.length === 0
    && unknownPathCount === 0
    && invalidPaths.length === 0;
  return {
    schemaVersion: ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
    status: complete ? "complete" : "partial",
    complete,
    validatedPaths: [...new Set(validatedPaths)].sort(),
    unverifiedPaths: finalUnverifiedPaths,
    unknownPaths,
    unknownPathCount,
    invalidPaths,
    invalidPathCount: invalidPaths.length,
  };
}
