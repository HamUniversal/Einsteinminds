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

  const addPath = (list, path) => {
    if (list.length < MAX_REPORTED_PATHS) list.push(path);
  };
  const markValidated = path => {
    validatedPaths.push(path);
    unverifiedPaths.delete(path.split(".")[0]);
  };
  const invalid = path => addPath(invalidPaths, path);
  const unknown = path => addPath(unknownPaths, path);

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

  if (isRecord(value.user)) {
    const user = value.user;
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
    // Other user fields, goals, journals, CVs, learning plans and avatar data
    // remain unverified until their writers and nested record variants are traced.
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
    "askThreads", "tutor", "assess", "user.goals", "user.journal", "user.cvs",
    "user.learning", "user.assessItems", "spell", "referral", "provider",
    "domains", "guestSaved", "billing", "notifications",
  ]) unverifiedPaths.add(path);

  return {
    schemaVersion: ACCOUNT_EXPORT_WORKSPACE_SCHEMA_V1,
    status: "partial",
    complete: false,
    validatedPaths: [...new Set(validatedPaths)].sort(),
    unverifiedPaths: [...unverifiedPaths].sort(),
    unknownPaths,
    unknownPathCount: Object.keys(value).filter(key => !TOP_LEVEL_KEYS.has(key)).length,
    invalidPaths,
    invalidPathCount: invalidPaths.length,
  };
}
