import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const failures = [];
const passes = [];
function requireText(text, description) {
  if (html.includes(text)) passes.push(description);
  else failures.push(description);
}
function forbidText(text, description) {
  if (!html.includes(text)) passes.push(description);
  else failures.push(description);
}

forbidText('<header class="topbar">', "Legacy top navigation is removed");
forbidText('id="globalSearch"', "Topbar global search input is removed");
forbidText('id="btnLang"', "Topbar language control is removed");
forbidText('id="btnTheme"', "Topbar theme control is removed");
forbidText('id="btnBell"', "Topbar notification control is removed");
forbidText('id="btnAudio"', "Topbar sound control is removed");
forbidText('id="btnAccount"', "Topbar account control is removed");
forbidText('id="popNotif"', "Notification popover is removed");
forbidText("function buildNotifPop", "Legacy notification popover renderer is removed");
forbidText('e.key === "k" || e.key === "K"', "Command-K shortcut is removed");
forbidText('e.key === "/"', "Slash-to-search shortcut is removed");

requireText('id="btnMobNav"', "A mobile navigation launcher remains available");
requireText(".mobile-nav-launcher{display:none}", "Mobile launcher is hidden on desktop by default");
requireText('class="iconbtn mobile-nav-launcher"', "Mobile launcher uses the intended UI class");
requireText('const SET_TABS = ["account", "appearance", "notifications", "language", "data", "about"]', "Notifications is a first-class Settings tab");
requireText('function paintSettingsNotifications(host)', "Settings renders notification preferences and history");
requireText('id = "settingsNotifCount"', "Settings exposes the unread notification count");
requireText('state.notificationsEnabled = enabled', "Notification on/off control updates state");
requireText('state.sound = enabled', "Sound on/off control updates state");
requireText('if (state.notificationsEnabled === false) return;', "Disabled notifications stop future in-app notice creation");
requireText('sound: false, notificationsEnabled: true, notifications: []', "New installs default to notifications enabled");
requireText('sound: state.sound === true, notificationsEnabled: state.notificationsEnabled !== false', "Both preferences survive account-state bootstrap");
requireText('merged.notificationsEnabled = merged.notificationsEnabled !== false;', "Existing device state upgrades safely with notifications enabled");
requireText('function renderTopbar() { updateBell(); }', "Existing internal render calls remain backward compatible");
requireText('launcher.setAttribute("aria-label", t("nav.openMenu"))', "Mobile navigation label follows the selected app language");
requireText('id="palClose"', "The existing command palette close control remains intact");
requireText('id="askDocumentFile"', "Ask Einstein file attachment remains intact");
requireText('const EM_R42_LEARNING_RECORDS_ENABLED = false;', "Production R42 learning-record feature remains disabled");

const baseGrid = html.match(/\.app\{display:grid;grid-template-columns:var\(--sidebar-w\) minmax\(0,1fr\);grid-template-rows:([^;]+);grid-template-areas:"side main"/);
if (baseGrid) passes.push("Desktop app shell has no empty topbar row");
else failures.push("Desktop app shell has no empty topbar row");

const forbiddenTopbarReferences = ['$("#btnLang")','$("#btnTheme")','$("#btnBell")','$("#btnAudio")','$("#btnAccount")','$("#globalSearch")'];
for (const ref of forbiddenTopbarReferences) {
  if (html.includes(ref)) failures.push("Stale topbar JavaScript reference remains: " + ref);
  else passes.push("No stale topbar JavaScript reference: " + ref);
}

for (const item of passes) console.log("PASS  " + item);
for (const item of failures) console.error("FAIL  " + item);
console.log(`\\nMaster UI validation: ${passes.length} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
