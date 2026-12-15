import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const endpoint = readFileSync("supabase/functions/provider-host-diagnostic/index.ts", "utf8");
const helper = readFileSync("supabase/functions/_shared/provider-host-diagnostic.mjs", "utf8");

assert.ok(endpoint.includes('import { isTrustedAdmin } from "../_shared/admin-auth.mjs";'),
  "The diagnostic must use the shared server-trusted administrator policy.");
assert.ok(endpoint.includes("supabase.auth.getUser(token)"),
  "The diagnostic must verify the signed-in user with Supabase Auth.");
assert.ok(endpoint.indexOf("supabase.auth.getUser(token)") < endpoint.indexOf("isTrustedAdmin(user,"),
  "Administrator authorization must happen only after Auth verification.");
assert.ok(endpoint.indexOf("isTrustedAdmin(user,") < endpoint.indexOf("const result = buildPrimaryProviderHostDiagnostic("),
  "Provider configuration must not be disclosed before the administrator gate.");
assert.ok(endpoint.includes('Deno.env.get("LLM_BASE_URL")'),
  "The diagnostic must read only the configured primary provider URL.");
for (const secretName of ["GROQ_API_KEY", "LLM_API_KEY", "CLOUDFLARE_AI_API_TOKEN", "SUPABASE_SERVICE_ROLE_KEY"]) {
  assert.ok(!endpoint.includes(secretName), "The diagnostic must never read " + secretName + ".");
}
assert.ok(!/\bfetch\s*\(/.test(endpoint),
  "The diagnostic must not contact the provider or any external destination.");
assert.ok(endpoint.includes('"Cache-Control": "no-store"'),
  "The hostname response must not be cached.");
assert.ok(endpoint.includes('request.method !== "POST"'),
  "The diagnostic must reject methods other than POST.");
assert.ok(endpoint.includes("if (!isAllowedOrigin(origin))"),
  "The diagnostic must enforce the origin allowlist.");
assert.ok(helper.includes("getPrimaryProviderHostname(configuredBase)"),
  "The helper must expose only the parsed hostname.");
assert.ok(!/return\s*\{[^}]*\bbase\s*:/s.test(helper),
  "The helper must not return the raw provider base URL.");

console.log("Provider-host diagnostic contract passed: verified Auth, trusted-admin gate, no provider call, no secret reads, hostname-only response.");
