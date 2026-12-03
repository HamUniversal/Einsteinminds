import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("staging/r42-app/index.html", "utf8");
const failures = [];
const passes = [];
function check(condition, message) {
  (condition ? passes : failures).push(message);
}
const expected = ["en", "es", "zh", "fr", "de", "it", "pt", "ru", "tr", "ar", "ko", "ja", "hi", "sw"];

check(html.includes('content="R42 staging only — never production"'), "Staging-only environment marker is preserved");
check(html.includes("ndbqwonnbxhrcgzhnulb.supabase.co") && !html.includes("fxxjainrhtdezyzbqynn"), "Staging Supabase project is preserved and production Supabase project is absent");
check(html.includes('id="homeMascot"') && html.includes('id="homeMascotImage"') && html.includes('id="homeMascotGreeting"'), "Staging home page contains the mascot panel and greeting region");
check(html.includes('src="/assets/mascots/einstein.webp"') && html.includes('id="homeMascotPause"') && html.includes('id="homeMascotNext"'), "Initial Einstein image uses the root-shared static asset and controls are present");
check(html.includes('class="home-intro-grid"') && html.includes("translateY(clamp("), "Mascot panel is moved lower within the home hero region");
const stageCss = html.match(/\.home-mascot-stage\{([^}]*)\}/);
check(!!stageCss && /background:transparent/.test(stageCss[1]) && /box-shadow:none/.test(stageCss[1]), "Mascot stage background is transparent");
check(html.includes("function makeHomeMascotTransparent(source)") && html.includes('toDataURL("image/png")'), "Opaque artwork background is converted to a transparent image");
check(html.includes("function loadHomeMascotImage(asset)") && html.includes("homeMascotImageCache"), "Mascot images are loaded with fallback handling and cached");
check(html.includes('candidates.push(new URL("/assets/mascots/" + asset + ".webp", location.href).href)'), "Nested staging route resolves mascot assets from the website root");
check(html.includes('const HOME_MASCOT_ROTATION_CODES = ["en", "es", "zh"].concat(LANG_ORDER.filter(code => !["en", "es", "zh"].includes(code)));'), "Greeting sequence starts English, Spanish, Simplified Chinese, then all other locales");
for (const key of ["HOME_MASCOT_GREETINGS", "HOME_MASCOT_UI_LABELS", "HOME_MASCOT_ALT"]) {
  const block = html.match(new RegExp("const " + key + " = \\{([\\s\\S]*?)\\n\\};"));
  const keys = block ? [...block[1].matchAll(/^\\s{2}([a-z]{2}):/gm)].map(m => m[1]) : [];
  check(JSON.stringify(keys.sort()) === JSON.stringify([...expected].sort()), key + " contains all 14 locales");
}
check(html.includes('speaker: index % 2 === 0 ? "Einstein" : "Mira"') && html.includes('asset: index % 2 === 0 ? "einstein" : "mira"'), "Einstein and Mira alternate as the greeting speaker and image");
check(html.includes("}, 3000);") && html.includes("homeMascotTimer = null;\\n    advanceHomeMascot(1);"), "Three-second timer clears and re-arms for continuous looping");
const canRotate = html.match(/function homeMascotCanRotate\\(\\)\\s*\\{([^}]*)\\}/);
check(!!canRotate && canRotate[1].includes('state.route === "home"') && canRotate[1].includes("!document.hidden") && canRotate[1].includes("!homeMascotPaused") && !canRotate[1].includes("homeMascotHoverPaused") && !canRotate[1].includes("homeMascotFocusPaused"), "Greeting loop is not interrupted by hover, focus, or reduced-motion preference");
check(html.includes('document.addEventListener("visibilitychange", scheduleHomeMascotRotation)'), "Cycle pauses while the browser tab is hidden");
check(html.includes("function renderHome() {\\n  initHomeMascot();"), "Mascot initialization is attached to the staging Home route");
check(html.includes("prefers-reduced-motion:reduce") && html.includes(".home-mascot-stage img,.home-mascot-control{transition:none!important}"), "Reduced-motion setting removes transitions but does not halt text rotation");

const transparencyMatch = html.match(/function makeHomeMascotTransparent\\(source\\) \\{[\\s\\S]*?\\n\\}/);
if (transparencyMatch) {
  const width = 7, height = 7;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 4] = 250;
    pixels[i * 4 + 1] = 250;
    pixels[i * 4 + 2] = 250;
    pixels[i * 4 + 3] = 255;
  }
  const setPixel = (x, y, r, g, b) => {
    const offset = (y * width + x) * 4;
    pixels[offset] = r; pixels[offset + 1] = g; pixels[offset + 2] = b;
  };
  for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) setPixel(x, y, 20, 20, 20);
  setPixel(3, 3, 255, 255, 255);
  let resultPixels = null;
  const context = {
    drawImage() {},
    getImageData() { return { data: pixels }; },
    putImageData(frame) { resultPixels = frame.data; }
  };
  const documentStub = {
    createElement() {
      return { getContext() { return context; }, toDataURL() { return "data:image/png;base64,synthetic"; } };
    }
  };
  try {
    const fn = vm.runInNewContext("(" + transparencyMatch[0] + ")", { document: documentStub, Uint8Array, Uint32Array, Math });
    const uri = fn({ naturalWidth: width, naturalHeight: height });
    check(uri === "data:image/png;base64,synthetic" && resultPixels[3] === 0 && resultPixels[(3 * width + 3) * 4 + 3] === 255,
      "Synthetic transparency test clears white background but preserves enclosed white robot details");
  } catch (error) {
    check(false, "Synthetic transparency test failed: " + (error && error.message ? error.message : String(error)));
  }
} else {
  check(false, "Transparency processing function exists for regression test");
}

for (const item of passes) console.log("PASS  " + item);
for (const item of failures) console.error("FAIL  " + item);
console.log("\\nR42 staging mascot validation: " + passes.length + " passed, " + failures.length + " failed");
if (failures.length) process.exit(1);
