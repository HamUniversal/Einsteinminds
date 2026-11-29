import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const file = "network-status.html";
const fail = [];
const pass = [];
if (!fs.existsSync(file)) {
  console.error("FAIL Missing network-status.html");
  process.exit(1);
}
const html = fs.readFileSync(file, "utf8");
const checks = [
  [html.includes('name="r42-network-diagnostics"'), "R42 diagnostics page is version-marked"],
  [html.includes("dns.google/resolve") && html.includes("cloudflare-dns.com/dns-query"), "Google and Cloudflare public DNS-over-HTTPS checks are included"],
  [html.includes("/auth/v1/health"), "Supabase Auth reachability is checked"],
  [html.includes('href="https://www.einsteinminds.com/"') && html.includes("Test www in a new tab"), "WWW can be tested by direct browser navigation"],
  [html.includes("cross-origin fetch") && html.includes("x-hcdn-request-id"), "WWW test avoids false CORS failures and explains CDN request ID capture"],
  [html.includes("__einsteinminds_r42_route_probe__"), "Hostinger rewrite fallback is probed without a destructive request"],
  [html.includes("readFullBody") && html.includes("response.body.getReader()") && html.includes("complete response body received"), "Website checks wait for complete response-body transfer"],
  [html.includes("Response headers arrived, but the full response body did not finish"), "Connection and response-body timeout phases are distinguished"],
  [html.includes("cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0") && html.includes("unpkg.com/@supabase/supabase-js@2.119.0"), "Current SDK and fallback CDN endpoints are checked"],
  [html.includes("navigator.clipboard.writeText") && html.includes("buildReport"), "Diagnostic report can be copied by explicit user action"],
  [html.includes("nothing is sent to Einstein Minds") && html.includes("does not store or transmit this report"), "Privacy and no-telemetry disclosures are present"],
  [html.includes("query your ISP") && html.includes("not prove reachability from every country"), "Global/ISP verification limitations are explicit"],
  [html.includes("Hostinger agent reports HTTP 200 for both apex and www") && html.includes("does not prove"), "Latest Hostinger apex/www HTTP 200 evidence is reflected"],
  [html.includes("compare local DNS with 1.1.1.1 and 8.8.8.8") && html.includes("IPv4 and IPv6"), "Affected-network DNS and IP-family diagnostics are explained"],
  [html.includes("cannot force IPv4 or IPv6 separately"), "Separate-family network testing limitation is explicit"],
  [html.includes("affected network") && html.includes("four curl tests"), "Diagnostics include affected-network instructions"],
  [!/<script\s+src\s*=|<link[^>]+href=["']https?:/i.test(html), "Diagnostics page has no third-party script, font or stylesheet dependency"],
  [!/(service_role|sb_secret_|SUPABASE_SERVICE_ROLE_KEY)/i.test(html), "No Supabase secret or service-role key appears in the diagnostics page"],
  [/AbortController/.test(html), "Network checks have bounded request timeouts"],
  [/textContent/.test(html), "Provider-returned diagnostic details are rendered as text, not HTML"]
];
for (const [ok, label] of checks) (ok ? pass : fail).push(label);

const script = (html.match(/<script>([\s\S]*?)<\/script>/i) || [])[1];
if (!script) fail.push("Missing inline diagnostics script");
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "einstein-r42-"));
  const candidate = path.join(dir, "network-status.js");
  fs.writeFileSync(candidate, script, "utf8");
  const result = spawnSync(process.execPath, ["--check", candidate], { encoding: "utf8" });
  if (result.status === 0) pass.push("Inline diagnostics JavaScript syntax is valid");
  else fail.push("Inline diagnostics JavaScript syntax error: " + (result.stderr || result.stdout));
  fs.rmSync(dir, { recursive: true, force: true });
}
const htaccess = fs.readFileSync(".htaccess", "utf8");
if (/RewriteCond\s+%\{REQUEST_FILENAME\}\s+!-f/i.test(htaccess) && /RewriteRule\s+\^\s+index\.html/i.test(htaccess)) {
  pass.push("Existing-file passthrough and SPA fallback are preserved for network-status.html");
} else fail.push("Hostinger direct-file serving / SPA fallback rules are missing");

for (const item of pass) console.log("PASS " + item);
for (const item of fail) console.error("FAIL " + item);
console.log(`R42 network validation: ${pass.length} passed, ${fail.length} failed.`);
if (fail.length) process.exit(1);
