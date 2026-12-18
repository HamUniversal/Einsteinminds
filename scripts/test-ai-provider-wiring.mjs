import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const agent = readFileSync("supabase/functions/agent/index.ts", "utf8");
const preview = readFileSync("supabase/functions/agent-tutor-preview/index.ts", "utf8");
const helper = readFileSync("supabase/functions/_shared/ai-provider-url.mjs", "utf8");
const classicUi = readFileSync("classic/index.html", "utf8");

assert.equal(preview, agent, "Production and preview Agent sources must remain byte-identical.");
assert.ok(agent.includes('import { getPrimaryProviderHostname, resolvePrimaryProviderBaseUrl } from "../_shared/ai-provider-url.mjs";'),
  "The Agent must import the shared provider guard and hostname-only diagnostic.");
assert.ok(agent.includes("const configuredProviderHost=getPrimaryProviderHostname(Deno.env.get(\"LLM_BASE_URL\"));")
  && agent.includes("provider_host:configuredProviderHost"),
  "The admin-only provider health response must expose only the sanitized configured hostname.");
assert.ok(classicUi.includes("data?.provider_host||data?.provider"),
  "The provider status UI must display the safe host label when the endpoint is rejected.");
assert.ok(helper.includes('url.hostname.toLowerCase() !== "api.groq.com"'),
  "The primary provider helper must enforce the exact Groq hostname.");
assert.ok(helper.includes('url.pathname !== "/openai/v1"'),
  "The primary provider helper must enforce the exact OpenAI-compatible API path.");
assert.ok(helper.includes("url.username || url.password")
  && helper.includes("url.port")
  && helper.includes("url.search || url.hash"),
  "The primary provider helper must reject URL credentials, custom ports, queries and fragments.");
assert.ok(helper.includes("LOCAL_CI_MOCK_URL")
  && helper.includes("kong:8000")
  && helper.includes("mock-openai"),
  "The local CI exception must be the exact internal Supabase mock URL.");

assert.match(agent, /fetch\(\`\$\{base\}\/models\`,\{[\s\S]*?redirect:"error"\}\)/,
  "Model discovery must reject provider redirects.");
assert.match(agent, /fetch\(base\+"\/models",\{[\s\S]*?redirect:"error"\}\)/,
  "The administrator provider-health probe must reject redirects.");
assert.match(agent, /return fetch\(\`\$\{base\}\/chat\/completions\`,\{[\s\S]*?redirect:"error"/,
  "Normal primary inference must reject provider redirects.");
assert.match(agent, /return fetch\(gpuRequest\.url,\{\.\.\.gpuRequest\.init,signal:requestSignal,redirect:"error"\}\)/,
  "The optional GPU inference route must reject provider redirects.");
assert.match(agent, /fetch\(requestData\.url,\{\.\.\.requestData\.init,signal:gpuController\.signal,redirect:"error"\}\)/,
  "The administrator-only GPU pilot route must reject redirects.");
const r2Fetch = agent.indexOf("const response=await fetch(targetUrl,init);");
const r2InitStart = agent.lastIndexOf("init={", r2Fetch);
assert.ok(r2Fetch > 0 && r2InitStart > 0
  && agent.slice(r2InitStart, r2Fetch).includes('redirect:"error"'),
  "The Groq/Cloudflare comparative benchmark must reject redirects for both provider requests.");
assert.ok(!/redirect:\s*["'](?:follow|manual)["']/.test(agent),
  "No Agent provider route may override redirect protection.");

const normalGuard = agent.indexOf("const primaryProviderUrl=resolvePrimaryProviderBaseUrl(");
const modelSelection = agent.indexOf("const model=await chooseModel", normalGuard);
assert.ok(normalGuard >= 0 && modelSelection > normalGuard,
  "The primary URL must be validated before model discovery.");
assert.ok(agent.includes("const groqProviderUrl=resolvePrimaryProviderBaseUrl(Deno.env.get(\"LLM_BASE_URL\"));"),
  "The synthetic R2 baseline must use the same approved provider URL guard.");

const healthAction = agent.indexOf('if(action==="health"){');
const healthAdminCheck = agent.indexOf('if(!trustedAdmin)return respond({error:"Administrator access is required to check provider health.",code:"ADMIN_REQUIRED"},403,requestId);', healthAction);
const healthUrlGuard = agent.indexOf("resolvePrimaryProviderBaseUrl(Deno.env.get(\"LLM_BASE_URL\"))", healthAction);
const healthHostDiagnostic = agent.indexOf("getPrimaryProviderHostname(Deno.env.get(\"LLM_BASE_URL\"))", healthAction);
assert.ok(healthAction >= 0 && healthAdminCheck > healthAction
  && healthHostDiagnostic > healthAdminCheck
  && healthUrlGuard > healthHostDiagnostic,
  "Provider-health URL diagnostics must remain administrator-only and expose the host only after the admin gate.");

console.log("AI provider wiring tests passed: endpoint guard, redirect denial, admin gating, route coverage and Agent parity.");
