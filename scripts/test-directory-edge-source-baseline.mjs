import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");
const search = read("supabase/functions/resource-search/index.ts");
const introduction = read("supabase/functions/provider-introduction/index.ts");
const doc = read("docs/PRODUCTION_DIRECTORY_EDGE_SOURCE_BASELINE_2026-12-13.md");

for (const [name, source] of [["resource-search", search], ["provider-introduction", introduction]]) {
  assert.ok(source.length > 1000, name + " source snapshot must be present and non-empty.");
  assert.match(source, /Deno\.serve\(/, name + " must expose a Deno Edge Function handler.");
  assert.match(source, /allowedOrigin|isAllowedOrigin/, name + " must apply an origin boundary.");
}

assert.match(search, /resource_category_counts/);
assert.match(search, /textSearch\("search_document"/);
assert.match(search, /slice\(0,180\)/);
assert.match(search, /resourceIds\.some\(\(id:string\)/);
assert.match(search, /resourceUrls\.some\(\(value:string\)/);
assert.match(search, /if\(!base\)return reply\(\{error:"Invalid catalogue search request"\},400,origin\)/);
assert.match(search, /if\(!baseSearch\)return reply\(\{error:"Invalid catalogue search request"\},400,origin\)/);
assert.match(search, /if\(!relatedBase\)return reply\(\{error:"Invalid catalogue search request"\},400,origin\)/);
assert.match(search, /resource_category_links/);
assert.match(search, /Cache-Control/);
assert.doesNotMatch(search, /\bfetch\s*\(/,
  "resource-search v43 should remain a Supabase catalogue query function, not an outbound web fetcher.");

assert.match(introduction, /SUPABASE_SERVICE_ROLE_KEY/);
assert.match(introduction, /fetchProviderDescription/);
assert.match(introduction, /current\.protocol\s*!==\s*"https:"/);
assert.match(introduction, /current\.hostname\.toLowerCase\(\)\s*!==\s*host/);
assert.match(introduction, /redirect\s*<=\s*2/);
assert.match(introduction, /8500/);
assert.match(introduction, /readBounded\(response, ?600000\)/);
const providerFetch = introduction.slice(
  introduction.indexOf("async function fetchProviderDescription"),
  introduction.indexOf("\nDeno.serve")
);
const deadlineStart = providerFetch.indexOf("setTimeout");
const responseBodyRead = providerFetch.indexOf("await readBounded(response, 600000)");
const deadlineCleanup = providerFetch.indexOf("clearTimeout(timer)");
assert.ok(deadlineStart >= 0 && deadlineStart < responseBodyRead,
  "The provider deadline must start before fetching the provider response.");
assert.ok(responseBodyRead >= 0 && responseBodyRead < deadlineCleanup,
  "The provider timeout must remain active until the response body has been fully consumed.");
assert.match(providerFetch, /signal: controller\.signal/,
  "The same abort signal must cover provider fetch and response-body consumption.");
assert.match(providerFetch, /await response\.body\?\.cancel\(\)/,
  "Redirect and rejected response bodies must be cancelled before continuing.");
assert.match(providerFetch, /finally \{\s*clearTimeout\(timer\);\s*\}/,
  "The provider deadline must be cleared after the full fetch/body-read operation.");
assert.match(introduction, /30\*24\*60\*60\*1000/);
assert.match(introduction, /24\*60\*60\*1000/);
assert.match(introduction, /method:\s*"GET"/);
assert.match(introduction, /"User-Agent"/);

 // Exercise the production helper bodies with a deterministic response stream
 // that emits headers and one chunk, then stalls until its AbortSignal fires.
 const extractAsyncFunction = name => {
   const start = introduction.indexOf(`async function ${name}(`);
   assert.ok(start >= 0, name + " helper must be present.");
   const end = introduction.indexOf("\n}\n", start);
   assert.ok(end >= 0, name + " helper must have a complete top-level body.");
   return introduction.slice(start, end + 2);
 };
 const readBoundedSource = extractAsyncFunction("readBounded")
   .replace("response: Response, maxBytes: number", "response, maxBytes")
   .replace(/:\s*Uint8Array\[\]/g, "");
 const fetchProviderDescriptionSource = extractAsyncFunction("fetchProviderDescription")
   .replace("raw: string, host: string", "raw, host");

 let deadlineDelay = null;
 let deadlineCleared = false;
 let abortObserved = false;
 let bodyController;
 let requestOptions;
 const runtime = vm.createContext({
   URL,
   Response,
   TextDecoder,
   AbortController,
   assertPublicHost: async () => {},
   setTimeout: (callback, delay) => {
     deadlineDelay = delay;
     return setImmediate(callback);
   },
   clearTimeout: handle => {
     deadlineCleared = true;
     clearImmediate(handle);
   },
   fetch: async (_url, options) => {
     requestOptions = options;
     const body = new ReadableStream({
       start(controller) {
         bodyController = controller;
         controller.enqueue(new TextEncoder().encode("<html>"));
       }
     });
     options.signal.addEventListener("abort", () => {
       abortObserved = true;
       bodyController.error(new DOMException("The operation was aborted.", "AbortError"));
     }, { once: true });
     return new Response(body, {
       status: 200,
       headers: { "content-type": "text/html" }
     });
   }
 });
 const actualReadBounded = vm.runInContext(`${readBoundedSource}\nreadBounded`, runtime);
 runtime.readBounded = async (...args) => {
   assert.equal(deadlineCleared, false,
     "The provider deadline must still be active when streamed-body consumption begins.");
   return actualReadBounded(...args);
 };
 const fetchProviderDescription = vm.runInContext(
   `${fetchProviderDescriptionSource}\nfetchProviderDescription`,
   runtime
 );
 await assert.rejects(
   fetchProviderDescription("https://provider.example/resource", "provider.example"),
   error => error?.name === "AbortError",
   "A provider response that stalls after its first chunk must be aborted."
 );
 assert.equal(deadlineDelay, 8500, "The stream deadline must remain 8.5 seconds per HTTP hop.");
 assert.equal(requestOptions?.method, "GET");
 assert.equal(requestOptions?.redirect, "manual");
 assert.ok(requestOptions?.signal?.aborted, "The fetch signal must be aborted during body consumption.");
 assert.equal(abortObserved, true, "The stalled response stream must observe the abort.");
 assert.equal(deadlineCleared, true, "The timer must be cleaned up after the body-read failure.");

 
 // Exercise a same-host redirect followed by a successful bounded HTML read.
 let redirectBodyCancelled = false;
 let redirectFetchCount = 0;
 let publicHostChecks = 0;
 const successfulDeadlines = [];
 const clearedDeadlines = [];
 const redirectBody = new ReadableStream({
   start(controller) {
     controller.enqueue(new Uint8Array([1]));
   },
   cancel() {
     redirectBodyCancelled = true;
   }
 });
 const successfulRuntime = vm.createContext({
   URL,
   Response,
   TextDecoder,
   AbortController,
   assertPublicHost: async host => {
     assert.equal(host, "provider.example");
     publicHostChecks += 1;
   },
   findDescription: html => html.includes("Safe provider introduction")
     ? { introduction: "Safe provider introduction", source_kind: "meta:description" }
     : null,
   setTimeout: (_callback, delay) => {
     successfulDeadlines.push(delay);
     return successfulDeadlines.length;
   },
   clearTimeout: handle => {
     clearedDeadlines.push(handle);
   },
   fetch: async (url, options) => {
     redirectFetchCount += 1;
     assert.equal(options.method, "GET");
     assert.equal(options.redirect, "manual");
     assert.ok(options.signal instanceof AbortSignal);
     assert.equal(options.headers.Authorization, undefined,
       "No caller Authorization header may be forwarded to provider pages.");
     if (redirectFetchCount === 1) {
       assert.equal(url, "https://provider.example/resource");
       return new Response(redirectBody, {
         status: 302,
         headers: { location: "/final" }
       });
     }
     assert.equal(url, "https://provider.example/final");
     return new Response(
       new TextEncoder().encode('<html><meta name="description" content="Safe provider introduction"></html>'),
       { status: 200, headers: { "content-type": "text/html" } }
     );
   }
 });
 successfulRuntime.readBounded = vm.runInContext(`${readBoundedSource}\nreadBounded`, successfulRuntime);
 const successfulFetchProviderDescription = vm.runInContext(
   `${fetchProviderDescriptionSource}\nfetchProviderDescription`,
   successfulRuntime
 );
 const successfulMetadata = await successfulFetchProviderDescription(
   "https://provider.example/resource",
   "provider.example"
 );
 assert.equal(successfulMetadata?.introduction, "Safe provider introduction");
 assert.equal(successfulMetadata?.source_kind, "meta:description");
 assert.equal(successfulMetadata?.source_url, "https://provider.example/final");
 assert.equal(redirectBodyCancelled, true, "Redirect response bodies must be cancelled.");
 assert.equal(redirectFetchCount, 2, "A single same-host redirect must be followed.");
 assert.equal(publicHostChecks, 2, "The official host must be revalidated on every hop.");
 assert.deepEqual(successfulDeadlines, [8500, 8500],
   "Each provider HTTP hop must have its own 8.5-second deadline.");
 assert.deepEqual(clearedDeadlines, [1, 2],
   "Each hop deadline must be cleared only after redirect cancellation or body consumption.");

 // Rejected provider responses must release their bodies before returning.
 for (const scenario of [
   { status: 503, contentType: "text/html", expected: /provider_http_503/ },
   { status: 200, contentType: "application/json", expected: /provider_not_html/ }
 ]) {
   let rejectedBodyCancelled = false;
   let rejectedTimerCleared = false;
   const rejectedRuntime = vm.createContext({
     URL,
     Response,
     TextDecoder,
     AbortController,
     assertPublicHost: async () => {},
     setTimeout: () => 1,
     clearTimeout: () => { rejectedTimerCleared = true; },
     fetch: async () => new Response(new ReadableStream({
       start(controller) {
         controller.enqueue(new TextEncoder().encode("rejected response body"));
       },
       cancel() {
         rejectedBodyCancelled = true;
       }
     }), {
       status: scenario.status,
       headers: { "content-type": scenario.contentType }
     })
   });
   const rejectedFetch = vm.runInContext(
     `${fetchProviderDescriptionSource}\nfetchProviderDescription`,
     rejectedRuntime
   );
   await assert.rejects(
     rejectedFetch("https://provider.example/resource", "provider.example"),
     scenario.expected
   );
   assert.equal(rejectedBodyCancelled, true,
     "Non-success and unsupported-content-type response bodies must be cancelled.");
   assert.equal(rejectedTimerCleared, true,
     "Rejected response paths must clear their per-hop deadline.");
 }

 // The outbound fetch follows no more than two same-host redirects.
 let redirectLimitFetches = 0;
 let redirectLimitCancels = 0;
 let redirectLimitHostChecks = 0;
 const redirectLimitTimerClears = [];
 const redirectLimitRuntime = vm.createContext({
   URL,
   Response,
   TextDecoder,
   AbortController,
   assertPublicHost: async () => { redirectLimitHostChecks += 1; },
   setTimeout: (_callback, delay) => {
     assert.equal(delay, 8500);
     return redirectLimitFetches + 1;
   },
   clearTimeout: handle => { redirectLimitTimerClears.push(handle); },
   fetch: async () => {
     redirectLimitFetches += 1;
     return new Response(new ReadableStream({
       cancel() { redirectLimitCancels += 1; }
     }), {
       status: 302,
       headers: { location: `/redirect-${redirectLimitFetches}` }
     });
   }
 });
 const redirectLimitFetch = vm.runInContext(
   `${fetchProviderDescriptionSource}\nfetchProviderDescription`,
   redirectLimitRuntime
 );
 await assert.rejects(
   redirectLimitFetch("https://provider.example/resource", "provider.example"),
   /provider_redirect_limit/
 );
 assert.equal(redirectLimitFetches, 3,
   "The helper may issue the initial request and follow at most two redirects.");
 assert.equal(redirectLimitHostChecks, 3,
   "The public-host check must run before every redirect hop.");
 assert.equal(redirectLimitCancels, 3,
   "Every redirect response body, including the over-limit response, must be cancelled.");
 assert.deepEqual(redirectLimitTimerClears, [1, 2, 3],
   "Every redirect hop must clear its timeout.");
 
 // The streamed byte cap must cancel a response as soon as it is exceeded.
 let oversizedBodyCancelled = false;
 const oversizedResponse = new Response(new ReadableStream({
   start(controller) {
     controller.enqueue(new Uint8Array(600001));
   },
   cancel() {
     oversizedBodyCancelled = true;
   }
 }), { status: 200, headers: { "content-type": "text/html" } });
 await assert.rejects(
   actualReadBounded(oversizedResponse, 600000),
   /provider_page_too_large/
 );
 assert.equal(oversizedBodyCancelled, true,
   "An oversized provider response must be cancelled immediately.");



assert.doesNotMatch(
  introduction.slice(introduction.indexOf("async function fetchProviderDescription"), introduction.indexOf("Deno.serve")),
  /Authorization\s*:/,
  "The outbound provider-page GET must not forward a caller authorization header."
);

assert.ok(doc.includes("resource-search") && doc.includes("provider-introduction"));
assert.ok(doc.includes("does not forward the caller's Authorization header"));
assert.ok(doc.includes("does not deploy"));
assert.ok(doc.includes("SHA-256"));

console.log("Production directory Edge Function source baseline passed: bounded catalogue query, origin controls, same-host HTTPS provider fetch, redirect/timeout/size bounds, cache TTLs and no caller bearer forwarding.");
