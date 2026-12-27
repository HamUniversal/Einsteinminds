import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync("einsteinminds-app.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");

const start = app.indexOf("function paintOwnerProviderDiagnostics(host)");
const end = app.indexOf("\nfunction paintAdminConsole(host)", start);
assert.ok(start >= 0 && end > start, "Owner provider diagnostics renderer exists");
const panel = app.slice(start, end);

assert.match(panel, /if\s*\(!isOwner\(\)\)\s*return/, "Only a server-entitled owner can see the panel");
assert.match(panel, /functions\.invoke\("admin-diagnostics"/, "Panel calls the authenticated administrator diagnostics Edge Function");
assert.match(panel, /item\.status\s*===\s*"pass"/, "Pass results receive a success state");
assert.match(panel, /item\.status\s*===\s*"warn"/, "Warning results remain distinct from failures");
assert.match(panel, /output\.textContent/, "Untrusted diagnostic errors/details are rendered as text");
assert.doesNotMatch(panel, /innerHTML\s*=/, "Provider diagnostic details are never inserted as HTML");
assert.doesNotMatch(panel, /CLOUDFLARE_AI_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|SUPABASE_SERVICE_ROLE_KEY/, "No secret names or values are handled by browser code");
assert.match(app.slice(app.indexOf("function paintAdminConsole(host)")), /paintOwnerProviderDiagnostics\(host\)/, "Diagnostics panel is placed in the existing Admin settings view");
assert.ok(html.includes("/einsteinminds-app.js?v=20261228-owner-provider-diagnostics-1"), "Updated app bundle receives a new cache version");

console.log("PASS: owner-only provider diagnostics UI, safe result rendering, and cache version.");
