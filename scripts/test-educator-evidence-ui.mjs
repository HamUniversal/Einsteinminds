import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const ui = readFileSync("educator-evidence-ui.js", "utf8");
const app = readFileSync("einsteinminds-app.js", "utf8");

const assessmentStart = html.indexOf('<section class="page" id="page-assessment"');
const focusStart = html.indexOf('<!-- ---------- FOCUS ---------- -->', assessmentStart);
assert.ok(assessmentStart >= 0 && focusStart > assessmentStart, "Assessment page must exist");
const assessment = html.slice(assessmentStart, focusStart);
assert.ok(assessment.includes('id="educatorEvidencePanel"'), "Educator panel must be part of Assessments");
assert.ok(assessment.includes('id="eduTenantRef"'), "Tenant reference field is required");
assert.ok(assessment.includes('id="eduLearnerRef"'), "Assigned learner reference field is required");
assert.ok(assessment.includes('data-i18n="edu.privacy"'), "Privacy guidance must be localized");
assert.ok(assessment.includes('data-i18n-ph="edu.tenantPlaceholder"'));
assert.ok(assessment.includes('data-i18n-ph="edu.learnerPlaceholder"'));

const appScript = html.indexOf('src="/einsteinminds-app.js');
const educatorScript = html.indexOf('src="/educator-evidence-ui.js');
assert.ok(appScript >= 0 && educatorScript > appScript, "Educator UI must load after the host app");

const requiredUiFragments = [
  'String(state.user.role || "").toLowerCase() === "educator"',
  'supabase.functions.invoke("tenant-learning-evidence"',
  'action: "list"',
  'tenant_ref: tenantRef',
  'learner_ref: learnerRef',
  'const PAGE_LIMIT = 25',
  'let requestSequence = 0;',
  'let activeUserId = null;',
  'const accountChanged = currentUserId !== activeUserId;',
  'requestSequence++;',
  'activeRequest !== requestSequence || !educatorUser() || state.route !== "assessment"',
  'limit: PAGE_LIMIT',
  'item.schemaVersion !== "1.1.0"',
  'item.tenantRef !== tenantRef',
  'item.learnerRef !== learnerRef',
  'content.textContent = value || t("edu.notProvided")',
  't("edu.recorded"',
  't(displayed === 1 ? "edu.oneRecord" : "edu.manyRecords"'
];
for (const fragment of requiredUiFragments) {
  assert.ok(ui.includes(fragment), "Missing UI contract: " + fragment);
}
assert.doesNotMatch(ui, /innerHTML|localStorage|sessionStorage|indexedDB|download|export|correlationRef|sourceUserId|source_event_id|eventId/i,
  "Educator UI must not inject HTML, persist refs, export or surface internal correlation identifiers");

const translationKeys = [
  "edu.eyebrow", "edu.title", "edu.description", "edu.privacy", "edu.tenant",
  "edu.tenantPlaceholder", "edu.learner", "edu.learnerPlaceholder", "edu.view", "edu.loading",
  "edu.checking", "edu.invalidRefs", "edu.signIn", "edu.serviceUnavailable",
  "edu.noEvidence", "edu.oneRecord", "edu.manyRecords", "edu.accessError",
  "edu.recorded", "edu.competency", "edu.outcome", "edu.support", "edu.independence",
  "edu.notProvided", "edu.resultCorrect", "edu.resultPartial", "edu.resultIncorrect",
  "edu.supportNone", "edu.supportCue", "edu.supportHint", "edu.supportScaffold",
  "edu.supportWorked", "edu.supportFull", "edu.supportUnknown", "edu.independent",
  "edu.supported", "edu.independenceUnknown"
];
for (const key of translationKeys) {
  const marker = JSON.stringify(key) + ":[";
  const start = app.indexOf(marker);
  assert.ok(start >= 0, "Missing educator translation key: " + key);
  const arrayStart = start + marker.length;
  const arrayEnd = app.indexOf("]", arrayStart);
  assert.ok(arrayEnd > arrayStart, "Malformed translation array: " + key);
  const values = JSON.parse("[" + app.slice(arrayStart, arrayEnd) + "]");
  assert.equal(values.length, 14, key + " must have all 14 translations");
}

console.log("PASS educator assigned-evidence UI: role-gated visibility, opaque refs, exact-learner request, v1.1 whitelist, no local persistence/export, and complete 14-language localization");
