import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");
const agent = read("supabase/functions/agent/index.ts");
const preview = read("supabase/functions/agent-tutor-preview/index.ts");
const helper = read("supabase/functions/_shared/ai-provider-url.mjs");

assert.equal(agent, preview, "Production Agent and Tutor-preview must remain byte-identical.");
assert.ok(agent.includes('import { getPrimaryProviderHostname, resolvePrimaryProviderBaseUrl } from "../_shared/ai-provider-url.mjs";'),
  "Both Tutor routes must use the shared strict URL helper.");
assert.ok(helper.includes('url.hostname.toLowerCase() !== "api.groq.com"')
  && helper.includes('url.pathname !== "/openai/v1"')
  && helper.includes("url.username || url.password")
  && helper.includes("url.port")
  && helper.includes("url.search || url.hash"),
  "The helper must restrict credentials, ports, host, path, query and fragment.");
assert.ok(helper.includes("LOCAL_CI_MOCK_URL") && helper.includes("kong:8000")
  && helper.includes("mock-openai"),
  "The only HTTP exception must remain the exact explicit local CI mock.");

const normalGuard = agent.indexOf("const primaryProviderUrl=resolvePrimaryProviderBaseUrl(");
const modelSelection = agent.indexOf("const model=await chooseModel", normalGuard);
assert.ok(normalGuard >= 0 && modelSelection > normalGuard,
  "The normal Tutor route must validate the provider before model discovery.");
assert.ok(agent.includes("const base=primaryProviderUrl.base;"),
  "All primary model discovery and inference must use the canonical validated base.");
assert.match(agent, /fetch\(\x60\$\{base\}\/models\x60,\{[\s\S]*?redirect:"error"\}\)/,
  "Model discovery must reject redirects.");

const healthStart = agent.indexOf('if(action==="health"){');
const adminGate = agent.indexOf('if(!trustedAdmin)return respond({error:"Administrator access is required to check provider health.",code:"ADMIN_REQUIRED"},403,requestId);', healthStart);
const hostRead = agent.indexOf('getPrimaryProviderHostname(Deno.env.get("LLM_BASE_URL"))', healthStart);
const healthGuard = agent.indexOf('resolvePrimaryProviderBaseUrl(Deno.env.get("LLM_BASE_URL"))', healthStart);
const healthFetch = agent.indexOf('fetch(base+"/models"', healthStart);
const healthEnd = agent.indexOf("const prompt=text(body?.prompt", healthStart);
assert.ok(healthStart >= 0 && adminGate > healthStart && hostRead > adminGate
  && healthGuard > hostRead && healthFetch > healthGuard && healthFetch < healthEnd,
  "Provider health disclosure and probing must remain admin-gated and URL-validated.");

const primaryFetchStart = agent.indexOf('return fetch(`${base}/chat/completions`,{');
const primaryFetchEnd = agent.indexOf("});", primaryFetchStart);
assert.ok(primaryFetchStart >= 0 && primaryFetchEnd > primaryFetchStart
  && agent.slice(primaryFetchStart, primaryFetchEnd).includes('redirect:"error"'),
  "Normal Groq inference must reject redirects.");
assert.ok(agent.includes('return fetch(gpuRequest.url,{...gpuRequest.init,signal:requestSignal,redirect:"error"});'),
  "Normal optional GPU inference must reject redirects.");

const r2Guard = agent.indexOf('const groqProviderUrl=resolvePrimaryProviderBaseUrl(Deno.env.get("LLM_BASE_URL"));');
const r2Fetch = agent.indexOf("const response=await fetch(targetUrl,init);", r2Guard);
const r2Init = agent.lastIndexOf("init={", r2Fetch);
assert.ok(r2Guard >= 0 && r2Fetch > r2Guard && r2Init > r2Guard
  && agent.slice(r2Init, r2Fetch).includes('redirect:"error"'),
  "The comparative benchmark must validate Groq and reject redirects for both providers.");
assert.ok(agent.includes('fetch(requestData.url,{...requestData.init,signal:gpuController.signal,redirect:"error"})'),
  "The GPU pilot benchmark must reject redirects.");
assert.ok(!/redirect\s*:\s*["'](?:follow|manual)["']/.test(agent),
  "No Agent request may override redirect denial.");

console.log("AI provider wiring passed: strict endpoint allowlist, all AI-route redirect controls, admin-gated health check and Agent parity.");
