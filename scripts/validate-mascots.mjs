import fs from "node:fs";

const failures = [];
const passes = [];
function check(condition, message) {
  (condition ? passes : failures).push(message);
}

const html = fs.readFileSync("index.html", "utf8");
const expected = ["en", "es", "zh", "fr", "de", "it", "pt", "ru", "tr", "ar", "ko", "ja", "hi", "sw"];
const sequenceMatch = html.match(/const HOME_MASCOT_ROTATION_CODES = \["en", "es", "zh"\]\.concat\(LANG_ORDER\.filter\(code => !\["en", "es", "zh"\]\.includes\(code\)\)\);/);
check(!!sequenceMatch, "Greeting rotation promotes Simplified Chinese into slot three and preserves remaining locale order");

const greetingBlock = html.match(/const HOME_MASCOT_GREETINGS = \{([\s\S]*?)\n\};/);
const greetingKeys = greetingBlock ? [...greetingBlock[1].matchAll(/^\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
check(JSON.stringify(greetingKeys) === JSON.stringify(expected), "All 14 localized greetings exist exactly once in the required sequence");

const labelBlock = html.match(/const HOME_MASCOT_UI_LABELS = \{([\s\S]*?)\n\};/);
const labelKeys = labelBlock ? [...labelBlock[1].matchAll(/^\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
check(JSON.stringify([...labelKeys].sort()) === JSON.stringify([...expected].sort()), "Pause/resume/next controls are localized for all 14 supported languages");

const altBlock = html.match(/const HOME_MASCOT_ALT = \{([\s\S]*?)\n\};/);
const altKeys = altBlock ? [...altBlock[1].matchAll(/^\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
check(JSON.stringify([...altKeys].sort()) === JSON.stringify([...expected].sort()), "Both mascots have localized alternative text for all 14 languages");

check(html.includes('id="homeMascot"') && html.includes('id="homeMascotImage"') && html.includes('id="homeMascotGreeting"'), "Home page includes the mascot stage and greeting region");
check(html.includes('src="assets/mascots/einstein.webp"') && html.includes('id="homeMascotPause"') && html.includes('id="homeMascotNext"'), "Initial Einstein image and accessible pause/next controls are present");
check(html.includes('speaker: index % 2 === 0 ? "Einstein" : "Mira"') && html.includes('asset: index % 2 === 0 ? "einstein" : "mira"'), "Mascots alternate Einstein first, then Mira");
check(html.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout(() => {') && html.includes('}, 3000);'), "Greeting slot advances at exactly 3,000 milliseconds");
check(html.includes('homeMascotTimer = null;\n    advanceHomeMascot(1);') && html.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout'), "Three-second greeting timer re-arms continuously without duplicate timers");
check(html.includes('document.addEventListener("visibilitychange", scheduleHomeMascotRotation)'), "Rotation pauses when the document is hidden");
check(html.includes('pointerenter') && html.includes('pointerleave') && html.includes('focusin') && html.includes('focusout'), "Rotation pauses while the mascot region is hovered or focused");
check(html.includes('matchMedia("(prefers-reduced-motion: reduce)")') && html.includes('homeMascotMotionQuery.matches'), "Reduced-motion preference disables automatic rotation");
check(html.includes('greeting.lang = item.locale.bcp') && html.includes('greeting.dir = item.locale.dir'), "Greeting language and text direction follow the configured locale, including Arabic RTL");
check(html.includes('if (state.route !== "home") stopHomeMascotRotation()'), "Mascot timer is stopped when navigating away from the home page");
check(html.includes('const EM_R42_LEARNING_RECORDS_ENABLED = false;'), "Existing R42 learning-record feature remains explicitly disabled");

for (const file of ["assets/mascots/einstein.webp", "assets/mascots/mira.webp"]) {
  if (!fs.existsSync(file)) {
    check(false, file + " exists");
    continue;
  }
  const data = fs.readFileSync(file);
  const riff = data.toString("ascii", 0, 4) === "RIFF";
  const webp = data.toString("ascii", 8, 12) === "WEBP";
  const vp8 = data.toString("ascii", 12, 16) === "VP8 ";
  const sync = data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a;
  const width = vp8 && sync ? data.readUInt16LE(26) & 0x3fff : 0;
  const height = vp8 && sync ? data.readUInt16LE(28) & 0x3fff : 0;
  check(riff && webp && vp8 && sync && width === 768 && height === 768 && data.length > 10000,
    file + " is a complete 768×768 WebP asset (" + data.length + " bytes)");
}

for (const item of passes) console.log("PASS  " + item);
for (const item of failures) console.error("FAIL  " + item);
console.log("\nMascot validation: " + passes.length + " passed, " + failures.length + " failed");
if (failures.length) process.exit(1);
