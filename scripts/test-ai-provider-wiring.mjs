import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");
const agent = read("supabase/functions/agent/index.ts");
const preview = read("supabase/functions/agent-tutor-preview/index.ts");
const helper = read("supabase/functions/_shared/ai-provider-url.mjs");
const app = read("einsteinminds-app.js");

assert.equal(agent, preview, "Production and preview Agent sources must remain byte-identical.");
assert.ok(agent.includes('import { getPrimaryProviderHostname, resolvePrimaryProviderBaseUrl } from "../_shared/ai-provider-url.mjs";'),
  "The Agent must import the strict provider URL helper.");
const healthStart = agent.indexOf('if(action==="health"){');
const authGate = agent.indexOf('if(!trustedAdmin)return respond({error:"Administrator access is required to check provider health.",code:"ADMIN_REQUIRED"},403,requestId);', healthStart);
const hostRead = agent.indexOf('getPrimaryProviderHostname(Deno.env.get("LLM_BASE_URL"))', healthStart);
const urlGuard = agent.indexOf('resolvePrimaryProviderBaseUrl(Deno.env.get("LLM_BASE_URL"))', healthStart);
const providerFetch = agent.indexOf('fetch(base+"/models"', healthStart);
const healthEnd = agent.indexOf('const prompt=text(body?.prompt', healthStart);
assert.ok(healthStart >= 0 && authGate > healthStart && hostRead > authGate && urlGuard > hostRead,
  "Provider-host details must be inspected only after the trusted administrator gate.");
assert.ok(providerFetch > urlGuard && providerFetch < healthEnd,
  "The health request must occur only after strict URL approval.");
const health = agent.slice(healthStart, healthEnd);
assert.ok(health.includes("provider_host:configuredProviderHost")
  && health.includes("allowlist_approved:false")
  && health.includes("allowlist_approved:true"),
  "Health output must include hostname-only and allowlist-status fields.");
assert.match(health, /redirect:"error"/, "Provider health must reject redirects.");
assert.ok(helper.includes('url.hostname.toLowerCase() !== "api.groq.com"')
  && helper.includes('url.pathname !== "/openai/v1"'),
  "The URL helper must enforce the exact Groq host and API path.");
assert.ok(helper.includes("LOCAL_CI_MOCK_URL") && helper.includes("kong:8000") && helper.includes("mock-openai"),
  "Only the exact internal CI mock may use HTTP with explicit opt-in.");
assert.ok(app.includes('String(data.provider || "AI provider")'),
  "The existing owner-only health control must display the sanitized provider hostname.");
const normalRoute = 'const base=(Deno.env.get("LLM_BASE_URL")||"https://api.groq.com/openai/v1").replace(/';
assert.ok(agent.indexOf(normalRoute) > healthEnd,
  "The normal Tutor request route must remain unchanged until host verification is complete.");
console.log("AI provider health wiring passed: admin-only host disclosure, strict endpoint check, redirect denial and unchanged prompt routing.");
