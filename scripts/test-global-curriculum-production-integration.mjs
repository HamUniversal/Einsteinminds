import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const app = read("einsteinminds-app.js");
const html = read("index.html");
const agent = read("supabase/functions/agent/index.ts");
const helper = read("supabase/functions/_shared/curriculum-context.mjs");
const migration = read("supabase/migrations/20261222084230_global_curriculum_production_catalogue_v1.sql");

assert.match(html, /id="askCurriculumSystem"/, "Tutor must expose an optional curriculum system selector");
assert.match(html, /id="askCurriculumSubject"/, "Tutor must expose Mathematics/Science subject selection");
assert.match(html, /value="science">Science/, "Tutor must expose Science option");
assert.match(html, /value="english">English/, "Tutor must expose English option");
assert.match(app, /ASK_SCIENCE_PROFILE_BY_SYSTEM/, "Client selects an explicit Science profile");
assert.match(app, /ASK_ENGLISH_PROFILE_BY_SYSTEM/, "Client selects an explicit English profile");
assert.match(html, /id="askCurriculumProfile"/, "India must require an explicit board/profile choice");
assert.match(html, /id="askCurriculumLevel"/, "Learners must be able to state their exact grade/year/class");
assert.match(html, /not officially aligned or educator-approved/, "UI must disclose limited/unverified curriculum status");
assert.match(app, /curriculumSelection: askCurriculumSelectionCopy\(x\.curriculumSelection\)/, "Tutor thread state must preserve curriculum selection");
assert.match(app, /curriculum_selection: tutoring && state\.tutor/, "Only Tutor requests may send curriculum selection");
assert.match(agent, /buildCurriculumTutorContext, resolveCurriculumSelection/, "Production Tutor must resolve selected curriculum context");
assert.match(agent, /loadCurriculumFromEinsteinMcp/, "Production Tutor must retrieve selected curriculum through the Einstein MCP client");
assert.match(agent, /https:\/\/fxxjainrhtdezyzbqynn\.supabase\.co\/functions\/v1\/einstein-mcp/, "Production Tutor must use the production MCP endpoint");
assert.doesNotMatch(agent, /curriculum_catalogue_preview_v1/, "Production Tutor must not depend on the staging RPC");
assert.match(helper, /mathematics.*science|science.*mathematics/, "Production helper supports Science");
assert.match(helper, /do not borrow Mathematics outcomes/, "Science cannot inherit Math outcomes");
assert.match(helper, /mathematics.*science.*english/, "Tutor supports three isolated curriculum subjects");
assert.match(helper, /do not borrow Mathematics or Science outcomes/, "English cannot inherit Math or Science outcomes");
assert.match(helper, /PRODUCTION LIMITED PREVIEW/, "Tutor context must identify this as a limited production preview");
assert.match(helper, /metadata-only|metadata only|rights/i, "Tutor context must communicate source/provenance limits");
assert.match(migration, /environment','production_limited_preview'/, "Production catalogue response must identify its environment");
assert.match(migration, /security invoker/i, "Production catalogue RPC must use invoker rights");
assert.match(migration, /revoke all on function public\.curriculum_catalogue_v1\(text\) from public, anon, authenticated;/, "RPC must be denied to public, anonymous and authenticated roles");
assert.match(migration, /grant execute on function public\.curriculum_catalogue_v1\(text\) to service_role;/, "Only service_role receives RPC execution");
assert.equal((html.match(/<option value="(?:US|ENG|CAN|CHN|FIN|SGP|IND|ESP|FRA|DEU|ITA|PRT|RUS|TUR|SAU|KOR|JPN|KEN)"/g)||[]).length, 18, "UI system selector must cover all 18 registered system codes");

console.log("PASS: production Global Curriculum preview integration contracts verified.");
