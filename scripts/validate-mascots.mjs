import fs from "node:fs";
import vm from "node:vm";

const failures = [];
const passes = [];
function check(condition, message) {
  (condition ? passes : failures).push(message);
}

const html = fs.readFileSync("index.html", "utf8");
const app = fs.readFileSync("einsteinminds-app.js", "utf8");
const htaccess = fs.readFileSync(".htaccess", "utf8");
const favicon = fs.readFileSync("favicon.svg", "utf8");
const mascotPngAllowRule = "RewriteRule ^assets/mascots/(?:einstein|mira)\\.png$ - [L,NC]";
const mascotWebpAllowRule = "RewriteRule ^assets/mascots/(?:einstein|mira)\\.webp$ - [L]";
const assetDenyRule = "RewriteRule ^(?:assets|assets\\.[0-9]+|einsteinminds-groq-ask-hostinger";
const mascotPngAllowAt = htaccess.indexOf(mascotPngAllowRule);
const mascotWebpAllowAt = htaccess.indexOf(mascotWebpAllowRule);
const assetDenyAt = htaccess.indexOf(assetDenyRule);
const logoAllowRule = "RewriteRule ^assets/mascots/einsteinminds\\x20logo\\x20(?:black|white)\\.png$ - [L,NC]";
const faviconAllowRule = "RewriteRule ^assets/mascots/einsteinminds\\x20favicon\\.jpeg$ - [L,NC]";
const logoAllowAt = htaccess.indexOf(logoAllowRule);
const faviconAllowAt = htaccess.indexOf(faviconAllowRule);
check(
  mascotPngAllowAt >= 0 && mascotWebpAllowAt >= 0 && logoAllowAt >= 0 && faviconAllowAt >= 0 && assetDenyAt > mascotPngAllowAt && assetDenyAt > mascotWebpAllowAt && assetDenyAt > logoAllowAt && assetDenyAt > faviconAllowAt,
  "Both PNG mascots, theme logos, favicon and legacy WebP fallbacks are explicitly allowed before the broad assets deny rule",
);
check(
  htaccess.includes("RewriteRule ^(?:assets|assets\\.[0-9]+") && mascotPngAllowAt >= 0 && mascotWebpAllowAt >= 0,
  "The assets directory remains denied except for the exact mascot, theme-logo and favicon files",
);
check(htaccess.includes("RewriteRule ^assets/(?:einstein|mira)") && htaccess.includes("RewriteRule ^assets/einsteinminds"), "Root assets folder supports exact mascot, logo and favicon paths as a fallback");
check(favicon.includes('<clipPath id="round"><circle cx="32" cy="32" r="31.5"/></clipPath>')
  && favicon.includes('/assets/mascots/einsteinminds%20favicon.jpeg')
  && favicon.includes('/assets/einsteinminds%20favicon.jpeg'),
  "Round favicon SVG uses the supplied JPEG with both supported upload-folder fallbacks");
const expected = ["en", "es", "zh", "fr", "de", "it", "pt", "ru", "tr", "ar", "ko", "ja", "hi", "sw"];
const sequenceMatch = app.match(/const HOME_MASCOT_ROTATION_CODES = \["en", "es", "zh"\]\.concat\(LANG_ORDER\.filter\(code => !\["en", "es", "zh"\]\.includes\(code\)\)\);/);
check(!!sequenceMatch, "Greeting rotation promotes Simplified Chinese into slot three and preserves remaining locale order");

const greetingBlock = app.match(/const HOME_MASCOT_GREETINGS = \{([\s\S]*?)\n\};/);
const greetingKeys = greetingBlock ? [...greetingBlock[1].matchAll(/^\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
check(JSON.stringify(greetingKeys) === JSON.stringify(expected), "All 14 localized greetings exist exactly once in the required sequence");

const labelBlock = app.match(/const HOME_MASCOT_UI_LABELS = \{([\s\S]*?)\n\};/);
const labelKeys = labelBlock ? [...labelBlock[1].matchAll(/^\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
check(JSON.stringify([...labelKeys].sort()) === JSON.stringify([...expected].sort()), "Pause/resume/next controls are localized for all 14 supported languages");

const altBlock = app.match(/const HOME_MASCOT_ALT = \{([\s\S]*?)\n\};/);
const altKeys = altBlock ? [...altBlock[1].matchAll(/^\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
check(JSON.stringify([...altKeys].sort()) === JSON.stringify([...expected].sort()), "Both mascots have localized alternative text for all 14 languages");

check(html.includes('id="homeMascot"') && html.includes('id="homeMascotImage"') && html.includes('id="homeMascotGreeting"'), "Home page includes the mascot stage and greeting region");
check(html.includes('src="/assets/mascots/einstein.png?v=20261207-3" width="2048" height="2048"') && !html.includes('id="homeMascotPause"') && !html.includes('id="homeMascotNext"'), "Initial Home image uses the refreshed transparent Einstein PNG with both greeting controls removed");
check(html.includes('id="homeInfoLinks"') && html.includes('Explore knowledge') && html.includes('Play to learn') && html.includes('Refer a friend') && html.includes('Upgrade for more'), "Home footer contains all four requested in-app destinations");
check(app.includes('const HOME_MASCOT_ASSET_VERSION = "20261207-3"') && app.includes('url.searchParams.set("v", HOME_MASCOT_ASSET_VERSION)'), "Einstein and Mira image URLs force fresh uploaded asset versions");
check(app.includes('function updateBrandFavicon()') && app.includes('canvas.toDataURL("image/png")'), "Uploaded favicon JPEG is converted into a browser-compatible circular PNG icon");
check(app.includes('const pngFile = asset === "einstein" ? "einstein.png" : asset === "mira" ? "mira.png" : "";'), "Mascot loader maps the Einstein and Mira keys to the exact case-sensitive uploaded PNG filenames");
check(app.includes('candidates.push(new URL(directory + pngFile, location.href).href)')
  && app.includes('for (const directory of ["/assets/mascots/", "assets/mascots/", "/assets/", "assets/"])'),
  "Mascot loader checks transparent PNGs in both supported File Manager folders before WebP fallbacks");
check(app.includes('candidates.push(new URL("/assets/mascots/" + asset + ".webp", location.href).href)') && app.includes('candidates.push(new URL("assets/mascots/" + asset + ".webp", location.href).href)'), "Existing WebP mascots remain available as a fallback when PNG uploads are absent");
check(app.includes('if (!homeMascotHasTransparentCorner(loader)) result = makeHomeMascotTransparent(loader);'), "Transparent PNGs are displayed without destructive background processing");
check(app.includes('speaker: index % 2 === 0 ? "Einstein" : "Mira"') && app.includes('asset: index % 2 === 0 ? "einstein" : "mira"'), "Mascots alternate Einstein first, then Mira");
check(app.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout(() => {') && app.includes('}, 3000);'), "Greeting slot advances at exactly 3,000 milliseconds");
check(app.includes('homeMascotTimer = null;\n    advanceHomeMascot(1);') && app.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout'), "Three-second greeting timer re-arms continuously without duplicate timers");
check(app.includes('document.addEventListener("visibilitychange", scheduleHomeMascotRotation)'), "Rotation pauses only while the browser tab is hidden");
check(!app.includes('homeMascotHoverPaused') && !app.includes('homeMascotFocusPaused'), "Hovering or focusing the mascot does not interrupt the continuous greeting loop");
check(app.includes('matchMedia("(prefers-reduced-motion: reduce)")') && html.includes('.home-mascot-stage img,.home-mascot-control{transition:none!important}'), "Reduced-motion preference removes fades without stopping the content cycle");
check(app.includes('greeting.lang = item.locale.bcp') && app.includes('greeting.dir = item.locale.dir'), "Greeting language and text direction follow the configured locale, including Arabic RTL");
check(app.includes('function homeMascotHasTransparentCorner(source)') && app.includes('if (!homeMascotHasTransparentCorner(loader)) result = makeHomeMascotTransparent(loader);'), "Transparent supplied assets are used untouched while legacy opaque assets retain background cleanup");
check(app.includes('const homeMascotImageCache = Object.create(null)') && app.includes('function loadHomeMascotImage(asset)'), "Transparent mascot assets are cached after their first successful load");
const greetingCss = html.match(/\.home-mascot-greeting\{([^}]*)\}/);
check(!!greetingCss && /background:transparent/.test(greetingCss[1]) && /padding:0/.test(greetingCss[1]) && /border-radius:0/.test(greetingCss[1]), "Mascot greeting is displayed directly on the page without a visible container");
const speakerCss = html.match(/\.home-mascot-speaker\{([^}]*)\}/);
check(!!speakerCss && /display:none/.test(speakerCss[1]), "Only the greeting text is shown; the speaker label is hidden");
const mascotStageCss = html.match(/\.home-mascot-stage\{([^}]*)\}/);
check(!!mascotStageCss && /background:transparent/.test(mascotStageCss[1]) && /box-shadow:none/.test(mascotStageCss[1]), "Mascot stage itself has a fully transparent background");
const homeIntroCss = html.match(/\.home-intro-grid\{([^}]*)\}/);
const mascotPositionCss = html.match(/\.home-mascot\{([^}]*)\}/);
check(!!homeIntroCss && /display:flex/.test(homeIntroCss[1]) && /flex-direction:column/.test(homeIntroCss[1]) && /align-items:center/.test(homeIntroCss[1]) && !!mascotPositionCss && /margin:0 auto/.test(mascotPositionCss[1]) && /transform:none/.test(mascotPositionCss[1]),
  "Home intro is a centered vertical stack with a naturally centered mascot and no legacy top-navigation offset");
check(!html.includes("translateY(clamp(1.3rem,3.4vh,2.4rem))"),
  "Obsolete topbar-dependent mascot offset is absent");
const canRotate = app.match(/function homeMascotCanRotate\(\)\s*\{([^}]*)\}/);
check(!!canRotate && canRotate[1].includes('state.route === "home"') && canRotate[1].includes('!document.hidden') && !canRotate[1].includes('homeMascotPaused'), "Automatic rotation runs continuously on visible Home without manual controls");

check(app.includes('if (state.route !== "home") stopHomeMascotRotation()'), "Mascot timer is stopped when navigating away from the home page");
check(app.includes('const EM_R42_LEARNING_RECORDS_ENABLED = false;'), "Existing R42 learning-record feature remains explicitly disabled");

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
