import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("einsteinminds-app.js", "utf8");

assert.ok(app.includes("const EM_R42_LEARNING_RECORDS_ENABLED = false;"),
  "The master R42 learning-record switch must remain disabled");

const start = app.indexOf("const EM_R42_TENANT_REF_PATTERN");
const end = app.indexOf("function emR42BindMasteryToggle()", start);
assert.ok(start >= 0 && end > start, "Tenant disclosure client module must exist");
const disclosure = app.slice(start, end);

for (const fragment of [
  'emR42Invoke("learning-evidence-disclosure", { action: "notice", tenant_ref: tenantRef })',
  'emR42Invoke("learning-evidence-disclosure", { action: "status", tenant_ref: tenantRef })',
  'Promise.allSettled([',
  'String(noticeError.reasonCode || "").toUpperCase() === "NO_APPROVED_DISCLOSURE_NOTICE"',
  'action: "grant"',
  'policy_ref: current.notice.sourcePolicyRef',
  'policy_version: current.notice.policyVersion',
  'notice_sha256: current.notice.noticeSha256',
  '{ action: "withdraw", tenant_ref: tenantRef }',
  'emR42Invoke("learning-evidence-disclosure", body, crypto.randomUUID())',
  'notice.ok !== true',
  'disclosure.ok !== true',
  'notice.tenantRef !== tenantRef',
  'notice.purposeId !== "institutional-learning-evidence-disclosure"',
  'notice.noticeText.length > 20000',
  'verifiedDecision = decision;',
  'decision: verifiedDecision',
  'noticeText.textContent = emR42Disclosure.notice.noticeText',
  'if (!emR42Consent.enabled) throw new Error("Your optional learning record must be enabled first.")',
  'if (!checkbox.checked || !emR42Consent.enabled) return',
  'grant.disabled = !emR42Consent.enabled',
  'emR42DisclosureRequestSeq++',
  'if (emR42DisclosureWriteInProgress) throw new Error("An institution sharing decision is already being processed.")',
  'emR42DisclosureWriteInProgress = true;',
  'emR42DisclosureWriteInProgress = false;',
  'state.route !== "settings" || state.settingsTab !== "data"',
  'if (emR42Disclosure.decision === "granted")',
  'emR42AppendTenantWithdrawControl(result)'
]) {
  assert.ok(disclosure.includes(fragment), "Missing disclosure safety contract: " + fragment);
}

assert.ok(app.includes('const EM_R42_TENANT_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;'));
assert.ok(app.includes('const EM_R42_SEMVER_PATTERN = /^\\d+\\.\\d+\\.\\d+$/;'));
assert.ok(app.includes('const EM_R42_SHA256_PATTERN = /^[a-f0-9]{64}$/;'));

const settingsStart = app.indexOf("function paintSettingsData(host)");
const settingsEnd = app.indexOf("function ", settingsStart + 20);
assert.ok(settingsStart >= 0 && settingsEnd > settingsStart, "Settings Data render function must exist");
const settingsData = app.slice(settingsStart, settingsEnd);
assert.ok(settingsData.includes('id = "r42ConsentSettingsPanel"'));
assert.ok(settingsData.includes('id = "r42DisclosureSettingsPanel"'));

assert.doesNotMatch(disclosure, /innerHTML|localStorage|sessionStorage|indexedDB|download|export|roster|list_learners/i,
  "Tenant disclosure UI must not inject HTML, persist references, enumerate learners or export");
assert.doesNotMatch(disclosure, /student_number|learner_email|learner_name|sourceUserId|source_event_id/i,
  "Tenant disclosure UI must not collect or expose learner identifiers");

const translationKeys = [
  "r42.disclosureTitle", "r42.disclosureIntro", "r42.disclosurePrivacy",
  "r42.institutionRef", "r42.institutionPlaceholder", "r42.checkNotice",
  "r42.loading", "r42.approvedNotice", "r42.policyVersion",
  "r42.shareWithInstitution", "r42.withdrawInstitutionShare",
  "r42.sharedStatus", "r42.collectionOff", "r42.withdrawnStatus", "r42.notSharedStatus",
  "r42.collectionRequired", "r42.readAgree", "r42.noNotice",
  "r42.invalidRef", "r42.loadError", "r42.shareSuccess",
  "r42.withdrawSuccess", "r42.actionError", "r42.confirmWithdraw"
];
for (const key of translationKeys) {
  const marker = JSON.stringify(key) + ":[";
  const at = app.indexOf(marker);
  assert.ok(at >= 0, "Missing localized key: " + key);
  const startArray = at + marker.length;
  const endArray = app.indexOf("]", startArray);
  const values = JSON.parse("[" + app.slice(startArray, endArray) + "]");
  assert.equal(values.length, 14, key + " must have all 14 language translations");
  assert.ok(values.every(value => typeof value === "string" && value.trim()), key + " translations must be complete");
}

console.log("PASS R42 tenant disclosure UI: master switch remains off, exact institution notice/status, separate grant/withdraw (including when notice is unavailable), explicit collection consent gate, no local persistence/learner lookup/export, and 23 complete 14-language strings");
