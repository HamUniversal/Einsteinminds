import fs from "node:fs";
import vm from "node:vm";

const failures = [];
const passes = [];
function check(condition, message) {
  (condition ? passes : failures).push(message);
}

const html = fs.readFileSync("index.html", "utf8");
const htaccess = fs.readFileSync(".htaccess", "utf8");
const mascotWebpAllowRule = "RewriteRule ^assets/mascots/(?:einstein|mira)\\.webp$ - [L]";
const mascotPngAllowRule = "RewriteRule ^assets/mascots/(?:einstein|mira)\\.png$ - [L]";
const assetDenyRule = "RewriteRule ^(?:assets|assets\\.[0-9]+|einsteinminds-groq-ask-hostinger";
const mascotWebpAllowAt = htaccess.indexOf(mascotWebpAllowRule);
const mascotPngAllowAt = htaccess.indexOf(mascotPngAllowRule);
const assetDenyAt = htaccess.indexOf(assetDenyRule);
check(
  mascotWebpAllowAt >= 0 && mascotPngAllowAt >= 0 &&
    assetDenyAt > mascotWebpAllowAt && assetDenyAt > mascotPngAllowAt,
  "Only the two exact homepage mascot WebP and PNG files are allowed before the broad legacy assets deny rule",
);
check(
  htaccess.includes("RewriteRule ^(?:assets|assets\\.[0-9]+") &&
    mascotWebpAllowAt >= 0 && mascotPngAllowAt >= 0,
  "The legacy assets directory remains denied except for the four exact mascot compatibility paths",
);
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
const initialEinsteinPngIsRootSafe =
  html.includes('src="/assets/mascots/einstein.png"') ||
  html.includes('src="https://einsteinminds.com/assets/mascots/einstein.png"');
const absoluteEinsteinMiraPngFallbacks =
  [...html.matchAll(/new URL\("https:\/\/einsteinminds\.com\/assets\/mascots\/" \+ asset \+ "\.png", location\.href\)\.href/g)].length;
const localEinsteinMiraPngFallbacks =
  html.includes('new URL("/assets/mascots/" + asset + ".png", location.href).href') &&
  html.includes('new URL("assets/mascots/" + asset + ".png", location.href).href');
check(
  initialEinsteinPngIsRootSafe &&
    (localEinsteinMiraPngFallbacks || absoluteEinsteinMiraPngFallbacks >= 2) &&
    html.includes('id="homeMascotPause"') && html.includes('id="homeMascotNext"'),
  "Initial Einstein image and both rotation fallbacks use root-safe PNG URLs with accessible pause/next controls",
);
check(html.includes('speaker: index % 2 === 0 ? "Einstein" : "Mira"') && html.includes('asset: index % 2 === 0 ? "einstein" : "mira"'), "Mascots alternate Einstein first, then Mira");
check(html.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout(() => {') && html.includes('}, 3000);'), "Greeting slot advances at exactly 3,000 milliseconds");
check(html.includes('homeMascotTimer = null;\n    advanceHomeMascot(1);') && html.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout'), "Three-second greeting timer re-arms continuously without duplicate timers");
check(html.includes('document.addEventListener("visibilitychange", scheduleHomeMascotRotation)'), "Rotation pauses only while the browser tab is hidden");
check(!html.includes('homeMascotHoverPaused') && !html.includes('homeMascotFocusPaused'), "Hovering or focusing the mascot does not interrupt the continuous greeting loop");
check(html.includes('matchMedia("(prefers-reduced-motion: reduce)")') && html.includes('.home-mascot-stage img,.home-mascot-control{transition:none!important}'), "Reduced-motion preference removes fades without stopping the content cycle");
check(html.includes('greeting.lang = item.locale.bcp') && html.includes('greeting.dir = item.locale.dir'), "Greeting language and text direction follow the configured locale, including Arabic RTL");
check(html.includes('function homeMascotHasTransparentCorner(source)') && html.includes('if (!homeMascotHasTransparentCorner(loader)) result = makeHomeMascotTransparent(loader);'), "Transparent supplied assets are used untouched while legacy opaque assets retain background cleanup");
check(html.includes('const homeMascotImageCache = Object.create(null)') && html.includes('function loadHomeMascotImage(asset)'), "Transparent mascot assets are cached after their first successful load");
const greetingCss = html.match(/\.home-mascot-greeting\{([^}]*)\}/);
check(!!greetingCss && /background:transparent/.test(greetingCss[1]) && /padding:0/.test(greetingCss[1]) && /border-radius:0/.test(greetingCss[1]), "Mascot greeting is displayed directly on the page without a visible container");
const speakerCss = html.match(/\.home-mascot-speaker\{([^}]*)\}/);
check(!!speakerCss && /display:none/.test(speakerCss[1]), "Only the greeting text is shown; the speaker label is hidden");
const mascotStageCss = html.match(/\.home-mascot-stage\{([^}]*)\}/);
check(!!mascotStageCss && /background:transparent/.test(mascotStageCss[1]) && /box-shadow:none/.test(mascotStageCss[1]), "Mascot stage itself has a fully transparent background");
const mascotPositionCss = html.match(/\.home-mascot\{([^}]*)\}/);
check(!!mascotPositionCss && /translateY\(clamp\(/.test(mascotPositionCss[1]), "Mascot panel is shifted down into the vertical space below the top navigation");
const canRotate = html.match(/function homeMascotCanRotate\(\)\s*\{([^}]*)\}/);
check(!!canRotate && canRotate[1].includes('state.route === "home"') && canRotate[1].includes('!document.hidden') && canRotate[1].includes('!homeMascotPaused') && !canRotate[1].includes('homeMascotMotionQuery'), "Automatic rotation runs continuously on visible Home regardless of hover, focus, or reduced-motion settings");

check(html.includes('if (state.route !== "home") stopHomeMascotRotation()'), "Mascot timer is stopped when navigating away from the home page");
const isR42StagingUiPreview =
  (process.env.GITHUB_EVENT_NAME === "pull_request" &&
    process.env.GITHUB_HEAD_REF === "staging/r42-privacy-ui-preview-20261204" &&
    process.env.GITHUB_BASE_REF === "main") ||
  (process.env.GITHUB_EVENT_NAME === "pull_request" &&
    [
      "staging/r42-kid-age-assurance-20261204",
      "staging/r42-kid-webhook-lifecycle-20261204",
      "staging/r42-supabase-key-compat-20261204",
      "staging/r42-widget-challenge-poll-fallback-20261204",
      "staging/r43-human-interaction-engine-20261204",
      "staging/r44-human-interaction-calibration-20261204",
      "staging/r45-core-tutor-empathy-20261204",
      "staging/r46-empathy-output-guard-20261204",
      "staging/r47-answer-ownership-20261204",
      "staging/r48-no-premature-answer-20261204",
      "staging/r49-contextual-progression-20261204"
    ].includes(process.env.GITHUB_HEAD_REF) &&
    process.env.GITHUB_BASE_REF === "staging/r42-privacy-ui-preview-20261204") ||
  (process.env.GITHUB_EVENT_NAME === "push" &&
    [
      "refs/heads/staging/r42-eligibility-verification-20261204",
      "refs/heads/staging/r42-kid-age-assurance-20261204",
      "refs/heads/staging/r42-kid-webhook-lifecycle-20261204",
      "refs/heads/staging/r42-supabase-key-compat-20261204",
      "refs/heads/staging/r42-widget-challenge-poll-fallback-20261204",
      "refs/heads/staging/r43-human-interaction-engine-20261204",
      "refs/heads/staging/r44-human-interaction-calibration-20261204",
      "refs/heads/staging/r45-core-tutor-empathy-20261204",
      "refs/heads/staging/r46-empathy-output-guard-20261204",
      "refs/heads/staging/r47-answer-ownership-20261204",
      "refs/heads/staging/r48-no-premature-answer-20261204",
      "refs/heads/staging/r49-contextual-progression-20261204"
    ].includes(process.env.GITHUB_REF));
const expectedR42Flag = isR42StagingUiPreview ? "true" : "false";
check(
  html.includes(`const EM_R42_LEARNING_RECORDS_ENABLED = ${expectedR42Flag};`),
  isR42StagingUiPreview
    ? "R42 learning-record feature is enabled only on the isolated staging preview"
    : "Existing R42 learning-record feature remains explicitly disabled"
);

for (const file of ["assets/mascots/einstein.webp", "assets/mascots/mira.webp"]) {
  if (!fs.existsSync(file)) {
    check(false, file + " exists");
    continue;
  }
  const data = fs.readFileSync(file);
  const riff = data.toString("ascii", 0, 4) === "RIFF";
  const webp = data.toString("ascii", 8, 12) === "WEBP";
  const chunk = data.toString("ascii", 12, 16);
  let width = 0;
  let height = 0;
  let hasAlpha = false;
  let lossless = false;
  if (chunk === "VP8 " && data.length >= 30) {
    const sync = data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a;
    width = sync ? data.readUInt16LE(26) & 0x3fff : 0;
    height = sync ? data.readUInt16LE(28) & 0x3fff : 0;
  } else if (chunk === "VP8L" && data.length >= 25 && data[20] === 0x2f) {
    const header = data.readUInt32LE(21);
    width = (header & 0x3fff) + 1;
    height = ((header >>> 14) & 0x3fff) + 1;
    hasAlpha = !!((header >>> 28) & 1);
    lossless = true;
  }
  const legacyCompatible = chunk === "VP8 " && width === 768 && height === 768;
  const suppliedQuality = chunk === "VP8L" && lossless && hasAlpha && width === 2048 && height === 2048;
  check(riff && webp && (legacyCompatible || suppliedQuality) && data.length > 10000,
    file + " is a valid legacy 768px WebP or supplied lossless transparent 2048px WebP (" + data.length + " bytes)");
}

for (const item of passes) console.log("PASS  " + item);
for (const item of failures) console.error("FAIL  " + item);
console.log("\nMascot validation: " + passes.length + " passed, " + failures.length + " failed");
if (failures.length) process.exit(1);
