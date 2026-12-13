import assert from "node:assert/strict";
import fs from "node:fs";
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
assert.match(introduction, /current\.hostname\.toLowerCase\(\)!==host/);
assert.match(introduction, /redirect<=2/);
assert.match(introduction, /8500/);
assert.match(introduction, /readBounded\(response,600000\)/);
assert.match(introduction, /30\*24\*60\*60\*1000/);
assert.match(introduction, /24\*60\*60\*1000/);
assert.match(introduction, /method:"GET"/);
assert.match(introduction, /"User-Agent"/);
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
