import fs from "node:fs";
import vm from "node:vm";

const failures = [];
const passes = [];
function check(condition, message) {
  (condition ? passes : failures).push(message);
}

const html = fs.readFileSync("index.html", "utf8");
const htaccess = fs.readFileSync(".htaccess", "utf8");
const mascotAllowRule = "RewriteRule ^assets/mascots/(?:einstein|mira)\\.webp$ - [L]";
const assetDenyRule = "RewriteRule ^(?:assets|assets\\.[0-9]+|einsteinminds-groq-ask-hostinger";
const mascotAllowAt = htaccess.indexOf(mascotAllowRule);
const assetDenyAt = htaccess.indexOf(assetDenyRule);
check(
  mascotAllowAt >= 0 && assetDenyAt > mascotAllowAt,
  "Only the two required mascot WebP files are explicitly allowed before the broad legacy assets deny rule",
);
check(
  htaccess.includes("RewriteRule ^(?:assets|assets\\.[0-9]+") && mascotAllowAt >= 0,
  "The legacy assets directory remains denied except for the two exact homepage mascot files",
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
check(html.includes('src="/assets/mascots/einstein.webp"') && html.includes('id="homeMascotPause"') && html.includes('id="homeMascotNext"'), "Initial Einstein image uses a root-safe asset URL and accessible pause/next controls are present");
check(html.includes('speaker: index % 2 === 0 ? "Einstein" : "Mira"') && html.includes('asset: index % 2 === 0 ? "einstein" : "mira"'), "Mascots alternate Einstein first, then Mira");
check(html.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout(() => {') && html.includes('}, 3000);'), "Greeting slot advances at exactly 3,000 milliseconds");
check(html.includes('homeMascotTimer = null;\n    advanceHomeMascot(1);') && html.includes('if (!homeMascotTimer) homeMascotTimer = setTimeout'), "Three-second greeting timer re-arms continuously without duplicate timers");
check(html.includes('document.addEventListener("visibilitychange", scheduleHomeMascotRotation)'), "Rotation pauses only while the browser tab is hidden");
check(!html.includes('homeMascotHoverPaused') && !html.includes('homeMascotFocusPaused'), "Hovering or focusing the mascot does not interrupt the continuous greeting loop");
check(html.includes('matchMedia("(prefers-reduced-motion: reduce)")') && html.includes('.home-mascot-stage img,.home-mascot-control{transition:none!important}'), "Reduced-motion preference removes fades without stopping the content cycle");
check(html.includes('greeting.lang = item.locale.bcp') && html.includes('greeting.dir = item.locale.dir'), "Greeting language and text direction follow the configured locale, including Arabic RTL");
check(html.includes('function makeHomeMascotTransparent(source)') && html.includes('getImageData(0, 0, width, height)') && html.includes('putImageData(frame, 0, 0)') && html.includes('toDataURL("image/png")'), "White image backgrounds are converted to transparent PNGs at runtime");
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
check(html.includes('const EM_R42_LEARNING_RECORDS_ENABLED = false;'), "Existing R42 learning-record feature remains explicitly disabled");

const transparencyMatch = html.match(/function makeHomeMascotTransparent\(source\) \{[\s\S]*?\n\}/);
if (transparencyMatch) {
  const width = 7, height = 7;
  const syntheticPixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    syntheticPixels[i * 4] = 250;
    syntheticPixels[i * 4 + 1] = 250;
    syntheticPixels[i * 4 + 2] = 250;
    syntheticPixels[i * 4 + 3] = 255;
  }
  const setPixel = (x, y, r, g, b) => {
    const offset = (y * width + x) * 4;
    syntheticPixels[offset] = r;
    syntheticPixels[offset + 1] = g;
    syntheticPixels[offset + 2] = b;
  };
  for (let y = 2; y <= 4; y++) {
    for (let x = 2; x <= 4; x++) setPixel(x, y, 20, 20, 20);
  }
  setPixel(3, 3, 255, 255, 255); // Enclosed white robot panel must remain opaque.
  let processedPixels = null;
  const context = {
    drawImage() {},
    getImageData() { return { data: syntheticPixels }; },
    putImageData(frame) { processedPixels = frame.data; }
  };
  const stubDocument = {
    createElement() {
      return {
        width: 0, height: 0,
        getContext() { return context; },
        toDataURL() { return "data:image/png;base64,synthetic"; }
      };
    }
  };
  try {
    const makeTransparent = vm.runInNewContext("(" + transparencyMatch[0] + ")", { document: stubDocument, Uint8Array, Uint32Array, Math });
    const dataUrl = makeTransparent({ naturalWidth: width, naturalHeight: height });
    const backgroundAlpha = processedPixels[3];
    const enclosedWhiteAlpha = processedPixels[(3 * width + 3) * 4 + 3];
    check(dataUrl === "data:image/png;base64,synthetic" && backgroundAlpha === 0 && enclosedWhiteAlpha === 255,
      "Transparency flood fill removes edge-connected white background while preserving enclosed white robot panels");
  } catch (error) {
    check(false, "Transparency flood-fill synthetic test: " + (error && error.message ? error.message : String(error)));
  }
} else {
  check(false, "Transparency flood-fill function is available for synthetic testing");
}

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
