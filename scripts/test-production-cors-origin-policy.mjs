import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedOrigins = [
  "https://einsteinminds.com",
  "https://www.einsteinminds.com",
  "http://localhost:8888",
];

const productionFunctions = [
  "supabase/functions/agent/index.ts",
  "supabase/functions/agent-tutor-preview/index.ts",
  "supabase/functions/agent-rollback-v45/index.ts",
  "supabase/functions/platform-api/index.ts",
  "supabase/functions/provider-introduction/index.ts",
  "supabase/functions/resource-outbound/index.ts",
  "supabase/functions/resource-search/index.ts",
  "supabase/functions/paypal-subscriptions/index.ts",
];

for (const relativePath of productionFunctions) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  const originSet = source.match(/const\s+(?:allowedOrigins|origins|ALLOWED)\s*=\s*new Set\((\[[^\]]*\])\)/);
  assert.ok(originSet, relativePath + ": expected an explicit named CORS origin set");

  const origins = JSON.parse(originSet[1]);
  assert.deepEqual(origins, expectedOrigins, relativePath + ": CORS allowlist must be exact");

  assert.doesNotMatch(
    source,
    /hostingersite\.com|darkturquoise-magpie|honeydew-giraffe/i,
    relativePath + ": legacy Hostinger preview origins must not be allowed",
  );
  assert.doesNotMatch(
    source,
    /hostname\.endsWith\s*\(\s*["']\.hostingersite\.com["']\s*\)/,
    relativePath + ": wildcard Hostinger origin matching is forbidden",
  );

  assert.match(
    source,
    /if\s*\(!origin\s*\|\|\s*(?:allowedOrigins|origins|ALLOWED)\.has\(origin\)\)\s*return true;/,
    relativePath + ": no-Origin internal calls and exact allowlist behavior must remain",
  );
  assert.match(source, /Access-Control-Allow-Origin/, relativePath + ": CORS response header must remain");
}

console.log("Production CORS origin policy passed for " + productionFunctions.length + " active function sources.");
