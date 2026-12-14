/**
 * Account export workspace schema v1.
 *
 * This is a deliberately partial, non-mutating validator for workspace records
 * whose writers have been traced in the SPA. It never strips or rewrites data.
 * Unknown and malformed content remains in the preview payload and is reported
 * so the caller can keep the archive incomplete. It is not a full allowlist.
 */
export const ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1 = "1.0.0";

const TOP_LEVEL_KEYS = new Set([
  "sbMin", "uiDefaultsVersion", "lang", "theme", "tsize", "tsMig", "onboarded",
  "route", "routeParam", "user", "guestSaved", "prompts", "chat", "askThreads",
  "activeAskThreadId", "tutor", "domains", "focus", "assess", "billing",
  "discoverGroup", "pfTab", "settingsTab", "queue", "audit", "preview",
  "lastDomain", "sound", "notificationsEnabled", "notificationSound",
  "notifications", "accounts", "arcade", "wellbeing", "session", "bonus",
  "mastery", "referral", "connections", "chats", "space", "spell", "provider",
  "bookings", "chatAuto", "cloudSavedAt",
]);

const KNOWN_UNVERIFIED_TOP_LEVEL = new Set([
  "route", "routeParam", "user", "guestSaved", "chat", "askThreads",
  "activeAskThreadId", "tutor", "domains", "assess", "billing",
  "discoverGroup", "pfTab", "settingsTab", "queue", "audit", "notifications",
  "accounts", "referral", "connections", "chats", "space", "spell", "provider",
  "bookings", "chatAuto", "cloudSavedAt",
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

export function inspectAccountExportWorkspaceV1(value) {
  const unknownPaths = [];
  const invalidPaths = [];
  const validatedPaths = [];
  const unverifiedPaths = new Set(KNOWN_UNVERIFIED_TOP_LEVEL);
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
    lastDomain: v => isString(v, 80),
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
    if (valid) markValidated("space.autoTr");
    else unverifiedPaths.add("space");
  }

  if (Object.hasOwn(value, "askThreads")) {
    const threadKeys = new Set(["id", "title", "messages", "tutor", "createdAt", "updatedAt"]);
    const valid = inspectRecordArray("askThreads", value.askThreads, (thread, threadPath) => {
      if (!isRecord(thread)) return false;
      const knownThread = hasOnlyKeys(thread, threadKeys, threadPath, unknown);
      const metadataValid = isString(thread.id, 180, 1)
        && isString(thread.title, 80)
        && optional(thread, "createdAt", isTimestamp)
        && optional(thread, "updatedAt", isTimestamp)
        && optional(thread, "tutor", isRecord);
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
      return knownThread && metadataValid && messagesValid;
    }, 2000);
    if (valid) markValidated("askThreads.messages");
    else {
      invalid("askThreads.messages");
      unverifiedPaths.add("askThreads.messages");
    }
    // Thread tutor snapshots are a separate complex record with diagnostic,
    // mastery, misconception and learning-path substructures.
    unverifiedPaths.add("askThreads.tutor");
  }

  if (isRecord(value.user)) {
    const user = value.user;
    const userText = v => isString(v, MAX_WORKSPACE_TEXT_LENGTH);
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

    // Rich HTML notes and older journal variants have a separate lifecycle.
    // They remain explicitly unverified until their full schemas are traced.
    if (Object.hasOwn(user, "notes")) unverifiedPaths.add("user.notes");
    if (Object.hasOwn(user, "journal")) unverifiedPaths.add("user.journal");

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
    // The top-level user object remains incomplete because it contains
    // additional profile, avatar and legacy account fields not yet validated.
    unverifiedPaths.add("user");
  } else if (Object.hasOwn(value, "user") && value.user !== null) {
    invalid("user");
    unverifiedPaths.add("user");
  } else {
    unverifiedPaths.add("user");
  }

  // These sections have no complete v1 nested contract yet. Keep them explicitly
  // unverified instead of treating a successful top-level type check as coverage.
  for (const path of [
    "askThreads", "askThreads.tutor", "tutor", "assess", "user.notes", "user.journal",
    "spell", "referral", "provider", "domains", "guestSaved", "billing", "notifications",
  ]) unverifiedPaths.add(path);
  return {
    schemaVersion: ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
    status: "partial",
    complete: false,
    validatedPaths: [...new Set(validatedPaths)].sort(),
    unverifiedPaths: [...unverifiedPaths].sort(),
    unknownPaths,
    unknownPathCount,
    invalidPaths,
    invalidPathCount: invalidPaths.length,
  };
}
