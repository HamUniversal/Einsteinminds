import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const USER_ID = "a2d7c9e0-3f41-4a68-9bd2-7c1e5a6f8b90";
const GOAL_TEXT = "Practice algebra equations";
const initialPersonalization = {
  version: 1, enabled: true, responseStyle: "adaptive",
  explanationDetail: "balanced", exampleStyle: "mixed"
};

const fixture = [
  "(function () {",
  "const user = { id: " + JSON.stringify(USER_ID) + ", email: 'upe-browser-smoke@example.test', user_metadata: { display_name: 'UPE Browser Smoke', persona_role: 'student' } };",
  "const session = { access_token: 'ci-only-upe-browser-access-token', refresh_token: 'ci-only-upe-browser-refresh-token', token_type: 'bearer', expires_in: 3600, user };",
  "const workspace = { personalization: " + JSON.stringify(initialPersonalization) + ", user: { goals: [{ id: 'upe-browser-goal', text: " + JSON.stringify(GOAL_TEXT) + ", domain: 'math', status: 'active' }] } };",
  "window.__EM_UI_SMOKE_CALLS__ = [];",
  "window.__EM_UI_SMOKE_WORKSPACE__ = workspace;",
  "window.supabase = { createClient: function () { return {",
  "auth: { onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; }, getSession: async function () { return { data: { session: session }, error: null }; }, getUser: async function () { return { data: { user: user }, error: null }; } },",
  "functions: { invoke: async function (name, options) {",
  "const body = options && options.body ? JSON.parse(JSON.stringify(options.body)) : {};",
  "window.__EM_UI_SMOKE_CALLS__.push({ name: name, body: body });",
  "if (name === 'platform-api' && body.action === 'summary') return { data: { workspace: window.__EM_UI_SMOKE_WORKSPACE__, user: { name: 'UPE Browser Smoke' }, entitlement: { plan: 'free', billing: 'monthly', admin: false }, quota: { date: '2026-12-23', used: 0 } }, error: null };",
  "if (name === 'platform-api' && body.action === 'workspace_save') { window.__EM_UI_SMOKE_WORKSPACE__ = body.state || window.__EM_UI_SMOKE_WORKSPACE__; return { data: { ok: true }, error: null }; }",
  "if (name === 'platform-api') return { data: { ok: true }, error: null };",
  "if (name === 'agent' || name === 'agent-tutor-preview') return { data: { reply: 'Browser acceptance fixture response.', provider: 'groq', resources: [], resource_search_status: 'not_requested' }, error: null };",
  "return { data: { ok: true }, error: null };",
  "} } }; } };",
  "})();"
].join("\n");

const sourceHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const appScriptPattern = /(<script\s+src="\/einsteinminds-app\.js[^"]*"><\/script>)/;
assert.match(sourceHtml, appScriptPattern, "The main application script tag must exist.");
const servedHtml = sourceHtml.replace(appScriptPattern, "<script>" + fixture + "</script>\n$1");

const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".ico": "image/x-icon", ".json": "application/json; charset=utf-8"
};
const server = http.createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    if (pathname === "/favicon.ico") { res.writeHead(204).end(); return; }
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const resolved = path.resolve(ROOT, relative);
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) { res.writeHead(403).end("Forbidden"); return; }
    const data = relative === "index.html" ? servedHtml : fs.readFileSync(resolved);
    res.writeHead(200, {
      "Content-Type": mime[path.extname(resolved).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
});

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;

  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.route("**/*", route => route.request().url().startsWith(origin) ? route.continue() : route.abort());

  await page.goto(origin + "/#/home", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    try { return typeof isSigned === "function" && isSigned() && state.user && state.user.userId === "a2d7c9e0-3f41-4a68-9bd2-7c1e5a6f8b90"; }
    catch { return false; }
  }, null, { timeout: 20000 });
  console.log("PASS: Chromium loaded the real app with a controlled authenticated learner session.");

  const navSettings = page.locator("#navScroll .nav-item").filter({ hasText: "Settings" }).first();
  await navSettings.click();
  await page.locator("#setNav button").filter({ hasText: "Personalization" }).click();
  await page.waitForFunction(() => document.querySelectorAll("#setBody select").length === 3);
  const preferenceSelects = page.locator("#setBody select");
  assert.equal(await preferenceSelects.count(), 3);
  assert.equal(await preferenceSelects.nth(0).inputValue(), "adaptive");
  assert.equal(await preferenceSelects.nth(1).inputValue(), "balanced");
  assert.equal(await preferenceSelects.nth(2).inputValue(), "mixed");
  console.log("PASS: signed-in Settings exposes all three saved Tutor preference controls.");

  await preferenceSelects.nth(0).selectOption("direct_answer");
  await page.waitForFunction(() => state.personalization.responseStyle === "direct_answer");
  const tutorContext = await page.evaluate(() => emUpeTutorContext());
  assert.equal(tutorContext && tutorContext.goalText, GOAL_TEXT);
  console.log("PASS: explicit Portfolio goal is available as Tutor-only context while personalization is On.");

  await page.locator("#navScroll .nav-item").filter({ hasText: "Ask Einstein" }).first().click();
  await page.evaluate(() => { state.tutor.active = true; state.tutor.topic = "Algebra"; state.tutor.subjectArea = "math"; });
  await page.locator("#askInput").fill("Explain how to solve 2x + 3 = 7.");
  await page.locator("#askSend").click();
  await page.waitForFunction(() => window.__EM_UI_SMOKE_CALLS__.some(call => call.name === "agent"), null, { timeout: 15000 });
  const enabledRequest = await page.evaluate(() => window.__EM_UI_SMOKE_CALLS__.filter(call => call.name === "agent").at(-1));
  assert.equal(enabledRequest.body.personalization_preferences.responseStyle, "direct_answer");
  assert.equal(enabledRequest.body.personalization_context.goalText, GOAL_TEXT);
  console.log("PASS: real Tutor request builder sends the selected preference and explicit goal context while On.");

  await navSettings.click();
  await page.locator("#setNav button").filter({ hasText: "Personalization" }).click();
  await page.getByRole("button", { name: "Off", exact: true }).click();
  await page.waitForFunction(() => state.personalization.enabled === false);
  for (let i = 0; i < 3; i++) assert.equal(await preferenceSelects.nth(i).isDisabled(), true);
  const pausedState = await page.evaluate(() => ({
    preferences: emPersonalizationPreferences(),
    goalContext: emUpeTutorContext(),
    enabled: state.personalization.enabled
  }));
  assert.equal(pausedState.enabled, false);
  assert.equal(pausedState.preferences, undefined);
  assert.equal(pausedState.goalContext, undefined);
  await page.waitForFunction(() => window.__EM_UI_SMOKE_CALLS__.some(call =>
    call.name === "platform-api" && call.body.action === "workspace_save" &&
    call.body.state && call.body.state.personalization && call.body.state.personalization.enabled === false
  ), null, { timeout: 10000 });
  console.log("PASS: Off pauses both saved preference and Portfolio context, disables controls, and persists to the account workspace.");

  await page.locator("#navScroll .nav-item").filter({ hasText: "Ask Einstein" }).first().click();
  await page.locator("#askInput").fill("Explain the same equation using my current instructions.");
  await page.locator("#askSend").click();
  await page.waitForFunction(() => window.__EM_UI_SMOKE_CALLS__.filter(call => call.name === "agent").length >= 2, null, { timeout: 15000 });
  const pausedRequest = await page.evaluate(() => window.__EM_UI_SMOKE_CALLS__.filter(call => call.name === "agent").at(-1));
  assert.equal(Object.prototype.hasOwnProperty.call(pausedRequest.body, "personalization_preferences"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(pausedRequest.body, "personalization_context"), false);
  console.log("PASS: real Tutor request builder omits saved preferences and Portfolio context while Off.");

  await navSettings.click();
  await page.locator("#setNav button").filter({ hasText: "Personalization" }).click();
  await page.getByRole("button", { name: "On", exact: true }).click();
  await page.waitForFunction(() => state.personalization.enabled === true);
  for (let i = 0; i < 3; i++) assert.equal(await preferenceSelects.nth(i).isDisabled(), false);
  console.log("PASS: personalization can be resumed and the preference controls become available again.");

  assert.deepEqual(pageErrors, [], "The browser acceptance run must not produce uncaught page errors.");
  console.log("RESULT: PASS — authenticated UPE Settings UI, preference persistence, Tutor payload inclusion/suppression, and On/Off recovery.");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
