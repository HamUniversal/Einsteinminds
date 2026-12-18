import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rollback = readFileSync("supabase/functions/agent-rollback-v45/index.ts", "utf8");

assert.ok(
  rollback.includes('import { resolvePrimaryProviderBaseUrl } from "../_shared/ai-provider-url.mjs";'),
  "The legacy rollback function must use the shared primary-provider allowlist.",
);

const guardCalls = [...rollback.matchAll(/resolvePrimaryProviderBaseUrl\(/g)];
assert.equal(guardCalls.length, 2, "Both health and inference paths must validate the configured provider URL.");

const healthStart = rollback.indexOf('if(action==="health"){');
const healthGuard = rollback.indexOf("resolvePrimaryProviderBaseUrl(Deno.env.get(\"LLM_BASE_URL\"))", healthStart);
const healthFetch = rollback.indexOf('fetch(base+"/models"', healthStart);
assert.ok(healthStart >= 0 && healthGuard > healthStart && healthFetch > healthGuard,
  "The health endpoint must validate the provider URL before making a request.");
assert.match(rollback.slice(healthFetch, healthFetch + 300), /redirect:"error"/,
  "The health probe must reject provider redirects.");
assert.match(rollback.slice(healthStart, healthFetch), /provider:"Groq"/,
  "Health diagnostics must not disclose arbitrary configured hostnames.");

const modelDiscoveryStart = rollback.indexOf("async function chooseModel");
const modelDiscoveryFetch = rollback.indexOf('fetch(`\u0024{base}/models`', modelDiscoveryStart);
assert.ok(modelDiscoveryStart >= 0 && modelDiscoveryFetch > modelDiscoveryStart,
  "Model discovery function must exist.");
assert.match(rollback.slice(modelDiscoveryFetch, modelDiscoveryFetch + 260), /redirect:"error"/,
  "Model discovery must reject provider redirects.");

const inferenceGuard = rollback.indexOf("const providerUrl=resolvePrimaryProviderBaseUrl", healthStart + 1);
const modelChoice = rollback.indexOf("const model=await chooseModel(base,key,\"\")", inferenceGuard);
assert.ok(inferenceGuard > healthStart && modelChoice > inferenceGuard,
  "Normal inference must validate the provider URL before model discovery.");

const inferenceFetch = rollback.indexOf("response=await fetch(`\u0024{base}/chat/completions`", modelChoice);
assert.ok(inferenceFetch > modelChoice,
  "The primary inference request must be found after the guard.");
assert.match(rollback.slice(inferenceFetch, inferenceFetch + 500), /redirect:"error"/,
  "Normal inference must reject provider redirects.");

assert.ok(!rollback.includes('if(!base.toLowerCase().startsWith("https://"))'),
  "The legacy HTTPS-only check must not replace the exact host/path allowlist.");

console.log("Legacy rollback provider guard tests passed: exact allowlist ordering and redirect denial.");
