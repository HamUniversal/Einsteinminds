import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("index.html", "utf8");
const failures = [];
const passes = [];
const requireText = (value, label) => (html.includes(value) ? passes : failures).push(label);
const forbidText = (value, label) => (!html.includes(value) ? passes : failures).push(label);
const check = (condition, label) => (condition ? passes : failures).push(label);

forbidText('<header class="topbar">', "Top navigation is removed");
forbidText('id="globalSearch"', "Topbar search is removed");
forbidText('id="btnLang"', "Topbar language button is removed");
forbidText('id="btnTheme"', "Topbar theme button is removed");
forbidText('id="btnBell"', "Topbar notification button is removed");
forbidText('id="btnAudio"', "Topbar audio button is removed");
forbidText('id="btnAccount"', "Topbar account button is removed");
forbidText('id="popNotif"', "Legacy notification popover is removed");
forbidText("function buildNotifPop", "Legacy notification renderer is removed");
forbidText('e.key === "k" || e.key === "K"', "Command-K shortcut is removed");
forbidText('e.key === "/"', "Slash-to-search shortcut is removed");
requireText('id="btnMobNav"', "Mobile navigation launcher remains");
requireText(".mobile-nav-launcher{display:none}", "Mobile launcher has desktop-hidden default");
const nav = html.match(/const NAV_MAIN = \[([\s\S]*?)\];/);
const order = nav ? [...nav[1].matchAll(/r:\s*"([^"]+)"/g)].map(m => m[1]) : [];
check(JSON.stringify(order) === JSON.stringify(["home", "explore", "ask", "games"]), "Primary sidebar order is correct");
requireText('const NAV_TOOLS = [\n  { r: "portfolio"', "Portfolio, Discover, Assessment and Focus remain");
requireText('const NAV_FOOT = [\n  { r: "pricing"', "Pricing and Settings remain");

forbidText('data-i18n="home.ctaAsk"', "Home Ask CTA is removed");
forbidText('data-i18n="home.ctaExplore"', "Home Explore CTA is removed");
forbidText('id="homeChips"', "Home suggestion chips are removed");
forbidText('id="homeJump"', "Home Jump Back In is removed");
forbidText('id="homeDomains"', "Home Popular Domains is removed");
requireText('id="homeMascotImage"', "Home mascot image remains");
requireText('id="homeMascotPause"', "Home pause/resume control remains");
requireText('id="homeMascotNext"', "Home next-greeting control remains");
requireText('pause.setAttribute("aria-pressed", homeMascotPaused ? "true" : "false")', "Mascot control updates pressed state");
requireText("homeMascotPaused\n    ? '<svg", "Mascot pause/resume icon changes");
requireText("if (!homeMascotTimer) homeMascotTimer = setTimeout", "Mascot rotation remains single-timer guarded");
requireText('const HOME_MASCOT_ROTATION_CODES', "Multilingual mascot rotation sequence remains");

forbidText('id="askDocumentFile"', "Root Ask attachment input is removed");
forbidText('id="askAttach"', "Root Ask attachment button is removed");
forbidText('id="askDocumentRow"', "Root Ask attachment status is removed");
forbidText('id="askClear"', "Composer delete icon is removed");
forbidText('id="askTutorStart"', "Legacy bottom Tutor button is removed");
forbidText('id="askThreadSelect"', "Legacy conversation dropdown is removed");
forbidText('id="askChips"', "Ask suggestion chips are removed");
for (const token of ["askDocument","askAttachDocument","askPickDocument","askClearDocument","requestDocument","ASK_SUGGEST","pdfjsLib","mammoth"]) forbidText(token, "Removed root Ask code is absent: " + token);
requireText('id="askWorkspaceChat"', "Chat tab exists");
requireText('id="askWorkspaceTutor"', "Tutor tab is at the top");
requireText('id="askWorkspaceHistory"', "History tab exists");
requireText('id="askHistoryList"', "Conversation history list exists");
requireText('id="askNewThread"', "New conversation control exists");
requireText('function askDeleteThread(id)', "History conversations can be deleted independently");
requireText('ask.deleteConfirm', "History deletion asks for confirmation");
requireText('function askSwitchThread(id)', "History opens selected conversation");
requireText('if (newThread) {\n    newThread.disabled = askRequestBusy;', "New Conversation is disabled during an in-flight Ask request");
requireText('if (askRequestBusy) {\n      toast(t("ask.waitForResponse"), "info");', "New Conversation action has a defensive in-flight request guard");
requireText('state.tutor = target.tutor', "Conversation switch restores Tutor state");
requireText('function askOpenChatWorkspace()', "Chat has distinct conversation switching");
requireText('$("#askWorkspaceTutor").addEventListener("click", () => {', "Tutor tab has a direct interactive entry-point handler");
requireText('if (!isSigned()) {\n    openAuth("signin");\n    toast("Sign in to use Einstein Tutor.", "info");', "Tutor entry point requires authentication before starting a lesson");
requireText('$("#askWorkspaceNav").addEventListener("keydown"', "Ask tabs are keyboard accessible");
requireText('event.key === "ArrowRight"', "Ask tabs support arrow-key navigation");
requireText('id="askQuota"', "Ask quota/account indicator remains");
const askStart = html.indexOf('<section class="page" id="page-ask"');
const askEnd = html.indexOf('<!-- ---------- PORTFOLIO', askStart);
const ask = html.slice(askStart, askEnd);
check(ask.indexOf('id="askQuota"') < ask.indexOf('id="askInput"'), "Ask usage indicator is above composer");
requireText('class="ask-send"', "Ask send button is circular");
requireText('M12 19V5M5 12l7-7 7 7', "Ask send arrow points upward");

requireText('const SET_TABS = ["account", "appearance", "notifications", "language", "data"]', "Settings primary tabs remain");
requireText('function paintSettingsNotifications(host)', "Settings notification centre remains");
requireText('state.notificationsEnabled = enabled', "Notification master switch works");
requireText('state.sound = enabled', "Global sound switch works");
requireText('state.notificationSound = enabled', "Notification chime is independently configurable");
requireText('if (state.notificationsEnabled === false) return;', "Disabled notifications stop new in-app notices");
requireText('sound: false, notificationsEnabled: true, notificationSound: false', "Default sound/notification state is correct");
requireText('sound: state.sound === true, notificationsEnabled: state.notificationsEnabled !== false, notificationSound: state.notificationSound === true', "Device preferences survive bootstrap");
requireText('notificationSound: state.notificationSound === true', "Device preferences survive authenticated restore/reset");
requireText('if (state.notificationSound === true) SND.play("chime")', "Notification chime respects both toggles");
requireText('id = "settingsNotifCount"', "Notification centre shows unread count");
requireText('notif.clearAllConfirm', "Clear-all notification history requires confirmation");
requireText('(state.notifications || []).forEach(item => { item.read = true; })', "Mark-all-read action remains");
requireText('addTab("about", t("set.about"))', "About exists after Review Queue");
const settingsStart = html.indexOf("function renderSettings()");
const settingsEnd = html.indexOf("function paintSettingsBackups", settingsStart);
const settings = html.slice(settingsStart, settingsEnd);
check(settings.indexOf('addTab("admin"') < settings.indexOf('addTab("about"'), "About follows Review Queue in Settings");

requireText('function renderFocus()', "Focus page remains");
requireText('focus-wellbeing-layout', "Focus/Wellbeing share the balanced layout");
requireText('const wellbeingColumn = el("section", "focus-wellbeing-hub")', "Wellbeing Hub has the second column");
requireText('renderWellbeing(wellbeingColumn)', "Wellbeing Hub renders in that column");
requireText('@media(max-width:980px){.focus-wellbeing-layout{grid-template-columns:minmax(0,1fr)', "Focus/Wellbeing stack on smaller screens");

requireText('role="dialog" aria-modal="true" aria-labelledby="modalTitle"', "Modal remains an accessible labelled dialog");
requireText('id="modalClose"', "Modal close button remains visible");
requireText('function escClose(e)', "Escape-key dismissal remains");
requireText('$("#scrim").addEventListener("click"', "Outside-click dismissal remains");
requireText('modalReturnFocus', "Modal restores focus");
requireText('trapFocus(e, "#modal")', "Modal traps keyboard focus");
requireText('backdrop-filter:blur(22px)', "Modal uses translucent blur treatment");

requireText('const EM_R42_LEARNING_RECORDS_ENABLED = false;', "Production R42 remains disabled");
requireText('id="palClose"', "Command palette close control remains");
const shell = html.match(/\.app\{display:grid;grid-template-columns:var\(--sidebar-w\) minmax\(0,1fr\);grid-template-rows:([^;]+);grid-template-areas:"side main"/);
check(!!shell, "Desktop shell has no empty topbar row");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
check(new Set(ids).size === ids.length, "All static DOM IDs are unique");
function readDict(name) {
  const start = html.indexOf("const " + name + " = ");
  const open = html.indexOf("{", start), close = html.indexOf("\n};", open);
  if (start < 0 || open < 0 || close < 0) throw new Error("Missing locale dictionary " + name);
  return vm.runInNewContext("(" + html.slice(open, close + 2) + ")");
}
function dictForValidation(name) {
  const start = html.indexOf("const " + name + " = ");
  const open = html.indexOf("{", start), close = html.indexOf("\n};", open);
  if (start < 0 || open < 0 || close < 0) throw new Error("Missing locale dictionary " + name);
  return vm.runInNewContext("(" + html.slice(open, close + 2) + ")");
}
for (const name of ["STR","STR2"]) {
  const dict = readDict(name), keys = Object.keys(dict);
  const incomplete = keys.filter(key => !Array.isArray(dict[key]) || dict[key].length !== 14 || dict[key].some(value => typeof value !== "string" || !value.trim()));
  check(incomplete.length === 0, name + " contains " + keys.length + " complete entries for all 14 locales");
}
requireText('const LANG_ORDER = ["en", "es", "fr", "de", "it", "pt", "ru", "tr", "ar", "zh", "ko", "ja", "hi", "sw"]', "All 14 locales remain supported");
const extensionStart = html.indexOf("Object.assign(STR, {");
const extensionOpen = html.indexOf("{", extensionStart);
const extensionEnd = html.indexOf("\n});", extensionStart);
if (extensionStart < 0 || extensionOpen < 0 || extensionEnd < 0) throw new Error("Missing extended locale dictionary");
const extension = vm.runInNewContext("(" + html.slice(extensionOpen, extensionEnd + 2) + ")");
const addedKeys = ["notif.sound","notif.soundSub","notif.soundNeedsGlobal","notif.clearAllConfirm","ask.tabChat","ask.tabTutor","ask.tabHistory","ask.historyEmpty","ask.historyEmptySub","ask.messageCount","ask.deleteConversation","ask.deleteConfirm","ask.deleteAction","ask.deleteBusy","ask.waitForResponse","tr.availabilityTitle","tr.availabilityBody","tr.providerSecurityTitle","tr.providerSecurityBody"];
const missing = addedKeys.filter(key => !Array.isArray(extension[key]) || extension[key].length !== 14 || extension[key].some(value => typeof value !== "string" || !value.trim()));
check(missing.length === 0 && Object.keys(extension).length === addedKeys.length, "All 19 added notification, Ask and translation labels have complete 14-locale strings");
check(Object.keys(dictForValidation("STR")).length + Object.keys(dictForValidation("STR2")).length + Object.keys(extension).length === 802, "The release contains 802 fixed UI keys across all 14 locales");
requireText('document.documentElement.dir = loc.dir', "RTL direction support remains");

for (const item of passes) console.log("PASS  " + item);
for (const item of failures) console.error("FAIL  " + item);
console.log("\nMaster UI validation: " + passes.length + " passed, " + failures.length + " failed");
if (failures.length) process.exit(1);
