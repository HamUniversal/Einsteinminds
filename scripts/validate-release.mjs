import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const required = [
  "index.html",
  ".htaccess",
  "classic/index.html",
  "auth-route-guard.js",
  "einsteinminds-resource-network.js",
  "resource-network-core.js",
  "resource-network.css",
  "supabase/functions/agent/index.ts",
  "supabase/functions/agent-rollback-v45/index.ts",
];
const fail = [];
const pass = [];
for (const file of required) {
  if (!fs.existsSync(file)) fail.push(`Missing required release file: ${file}`);
  else if (fs.statSync(file).size === 0) fail.push(`Empty required release file: ${file}`);
  else pass.push(`Present: ${file} (${fs.statSync(file).size} bytes)`);
}
const root = fs.existsSync("index.html") ? fs.readFileSync("index.html", "utf8") : "";
const classic = fs.existsSync("classic/index.html") ? fs.readFileSync("classic/index.html", "utf8") : "";
const htaccess = fs.existsSync(".htaccess") ? fs.readFileSync(".htaccess", "utf8") : "";
const isR42StagingUiPreview =
  (process.env.GITHUB_EVENT_NAME === "pull_request" &&
    process.env.GITHUB_HEAD_REF === "staging/r42-privacy-ui-preview-20261204" &&
    process.env.GITHUB_BASE_REF === "main") ||
  (process.env.GITHUB_EVENT_NAME === "push" &&
    process.env.GITHUB_REF === "refs/heads/staging/r42-eligibility-verification-20261204");
const expectedSupabaseProjectUrl = isR42StagingUiPreview
  ? "https://ndbqwonnbxhrcgzhnulb.supabase.co"
  : "https://fxxjainrhtdezyzbqynn.supabase.co";
const forbiddenSupabaseProjectUrl = isR42StagingUiPreview
  ? "https://fxxjainrhtdezyzbqynn.supabase.co"
  : "https://ndbqwonnbxhrcgzhnulb.supabase.co";
if (root && !root.includes("r3.5-production-root-promotion-2026-11-28")) fail.push("Root homepage R3.5 release marker is missing");
if (root && !root.includes("final-production-release-r3.5-2026-11-28")) fail.push("Root homepage R3.5 production release identifier is missing");
else if (root) pass.push("Root homepage R3.5 release markers found");
if (root && !root.includes("const EM_R35_REVIEW_MODE = false;")) fail.push("Root homepage is still in review-only mode");
if (root && root.includes("R3.5 REVIEW COPY")) fail.push("Review-only banner must not be published");
if (root && !root.includes('id="palClose"')) fail.push("Search palette close control is missing");
if (root && !root.includes("askExportActiveThread(selectedExportThreadId)")) fail.push("Conversation export selection fix is missing");
if (root && !root.includes("Hello@einsteinminds.com")) fail.push("Official support email is missing");
if (root && root.includes("classic-workspace-link")) fail.push("Classic workspace shortcut should be removed from the sidebar");
if (root && (!root.includes(expectedSupabaseProjectUrl) || root.includes(forbiddenSupabaseProjectUrl))) {
  fail.push(isR42StagingUiPreview
    ? "Isolated R42 staging preview must use the staging Supabase project"
    : "Production root homepage must use the production Supabase project");
} else if (root) {
  pass.push(isR42StagingUiPreview
    ? "R42 staging preview is connected only to the isolated staging Supabase project"
    : "Root homepage Supabase project is the production project");
}
if (/service_role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_[A-Za-z0-9_-]+/i.test(root + classic)) fail.push("Potential Supabase service-role/secret key marker found in browser HTML");
else pass.push("No service-role/secret-key marker in browser HTML");
const r42Flag = root.match(/const EM_R42_LEARNING_RECORDS_ENABLED = (true|false);/);

if (process.env.GITHUB_EVENT_NAME === "pull_request" && process.env.GITHUB_HEAD_REF === "staging/r42-privacy-ui-preview-20261204" && isR42StagingUiPreview) {
  const previewOrigin = "https://deploy-preview-42--einsteinminds.netlify.app";
  const previewCorsFiles = [
    "supabase/functions/agent/index.ts",
    "supabase/functions/agent-tutor-preview/index.ts",
    "supabase/functions/learning-record/index.ts",
    "supabase/functions/learning-record-consent/index.ts",
  ];
  for (const file of previewCorsFiles) {
    if (!fs.existsSync(file)) {
      fail.push(`Missing staging preview CORS source: ${file}`);
      continue;
    }
    const source = fs.readFileSync(file, "utf8");
    if (!source.includes(previewOrigin)) fail.push(`${file} does not allow the exact Netlify staging preview origin`);
    else pass.push(`${file} allows the exact Netlify staging preview origin`);
  }
}

const r42RefreshStart = root.indexOf("async function emR42RefreshConsent(force)");
const r42RefreshGuard = root.indexOf("if (!EM_R42_LEARNING_RECORDS_ENABLED) {", r42RefreshStart);
const r42ConsentInvoke = root.indexOf('emR42Invoke("learning-record-consent"', r42RefreshStart);
const r42ChangeStart = root.indexOf("async function emR42ChangeConsent(action)");
const r42ChangeGuard = root.indexOf("if (!EM_R42_LEARNING_RECORDS_ENABLED) {", r42ChangeStart);
const expectedR42Flag = isR42StagingUiPreview ? "true" : "false";
if (!r42Flag || r42Flag[1] !== expectedR42Flag) {
  fail.push(isR42StagingUiPreview
    ? "R42 learning-record feature must be enabled only in the exact isolated staging preview"
    : "R42 learning-record client feature must remain explicitly disabled in production releases");
} else {
  pass.push(isR42StagingUiPreview
    ? "R42 learning-record feature is enabled only for the isolated staging UI preview"
    : "R42 learning-record client feature is explicitly default-off");
}
if (r42RefreshStart < 0 || r42RefreshGuard < r42RefreshStart || r42ConsentInvoke < 0 || r42RefreshGuard > r42ConsentInvoke) fail.push("Disabled R42 client must short-circuit before its consent-status network call");
else pass.push("R42 consent status polling is gated before any network request");
if (r42ChangeStart < 0 || r42ChangeGuard < r42ChangeStart) fail.push("Disabled R42 consent-change action is not protected by the client feature gate");
else pass.push("R42 consent-change action is blocked while the feature is disabled");

for (const asset of ["/resource-network.css", "/resource-network-core.js", "/einsteinminds-resource-network.js", "/auth-route-guard.js"]) {
  if (!classic.includes(asset)) fail.push(`Classic workspace does not reference ${asset}`);
  else pass.push(`Classic workspace references ${asset}`);
}
if (htaccess && !/DirectoryIndex\s+index\.html/i.test(htaccess)) fail.push(".htaccess does not set index.html as DirectoryIndex");
if (htaccess && !/RewriteRule\s+\^\(\?:assets/i.test(htaccess)) fail.push(".htaccess does not contain the expected duplicate-assets protection rule");
if (htaccess && !/RewriteRule\s+\^\(\?:supabase\|scripts\|docs\|tests/i.test(htaccess)) fail.push(".htaccess does not block source-only deployment folders");
if (htaccess) pass.push(".htaccess contains homepage directory index and duplicate-assets protection");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "einstein-r34-"));
let inlineCount = 0;
function checkInlineScripts(file, html) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match;
  let index = 0;
  while ((match = re.exec(html))) {
    const attrs = match[1] || "";
    const body = match[2] || "";
    if (/\bsrc\s*=/.test(attrs) || /\btype\s*=\s*["'](?:application\/(?:json|ld\+json|importmap)|text\/template)["']/i.test(attrs) || !body.trim()) continue;
    inlineCount++;
    const candidate = path.join(temp, `${path.basename(file)}-${index++}.js`);
    fs.writeFileSync(candidate, body);
    const result = spawnSync(process.execPath, ["--check", candidate], { encoding: "utf8" });
    if (result.status !== 0) fail.push(`Inline script syntax failure in ${file} block ${index}: ${result.stderr || result.stdout}`);
  }
}
if (root) checkInlineScripts("index.html", root);
if (classic) checkInlineScripts("classic/index.html", classic);
for (const file of ["auth-route-guard.js", "einsteinminds-resource-network.js", "resource-network-core.js"]) {
  if (!fs.existsSync(file)) continue;
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) fail.push(`JavaScript syntax failure in ${file}: ${result.stderr || result.stdout}`);
  else pass.push(`JavaScript syntax OK: ${file}`);
}
fs.rmSync(temp, { recursive: true, force: true });
pass.push(`Inline JavaScript blocks checked: ${inlineCount}`);
for (const item of pass) console.log(`PASS  ${item}`);
for (const item of fail) console.error(`FAIL  ${item}`);
console.log(`\\nRelease validation: ${pass.length} passed, ${fail.length} failed`);
if (fail.length) process.exit(1);
