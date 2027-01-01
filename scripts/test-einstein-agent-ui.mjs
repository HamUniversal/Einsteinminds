import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const ui = readFileSync("einstein-agent-ui.js", "utf8");
const backend = readFileSync("supabase/functions/einstein-agent/index.ts", "utf8");
const policy = readFileSync("supabase/functions/einstein-agent/policy.mjs", "utf8");

const appScript = html.indexOf('src="/einsteinminds-app.js');
const agentScript = html.indexOf('src="/einstein-agent-ui.js');
assert.ok(appScript >= 0 && agentScript > appScript, "Agent add-on must load after the existing app shell.");

assert.ok(ui.includes('section.id = "page-agent"'), "Agent page must be created.");
assert.ok(ui.includes('NAV_MAIN.push({ r: "agent"'), "Agent navigation must be added to the existing sidebar.");
assert.ok(ui.includes('if (typeof renderSidebar === "function") renderSidebar();'), "Sidebar must refresh after the add-on loads.");
assert.ok(ui.includes('requestedRoute === "agent"'), "Direct #/agent links must be supported.");
assert.ok(ui.includes('sb.functions.invoke("einstein-agent"'), "UI must call the guarded Agent Edge Function.");
assert.ok(ui.includes('Please sign in to Einstein Minds'), "Signed-out users must receive a sign-in prompt.");
assert.ok(ui.includes("Your request is not saved as chat history"), "UI must not imply persistent conversation history.");
assert.ok(ui.includes("Direct inbox access, automatic sorting, email sending and calendar connections are not active yet."), "UI must distinguish draft help from live mailbox access.");
assert.ok(ui.includes("Draft an email reply"), "UI must offer a simple text-only email drafting path.");
assert.ok(ui.includes("Triage pasted emails"), "UI must offer text-only email triage.");
assert.ok(policy.includes("Triage is analysis only"), "Email triage must not claim to update a live mailbox.");
assert.ok(ui.includes("Do not paste passwords, access tokens or highly sensitive information."), "UI must warn against submitting secrets or highly sensitive content.");
assert.ok(policy.includes("draft only from the text they choose to provide"), "Agent must draft only from user-provided email text.");

assert.ok(backend.includes('Deno.env.get("EINSTEIN_AGENT_ENABLED") !== "true"'), "Backend must fail closed while the feature flag is off.");
assert.ok(backend.includes("requireActiveGeaSession"), "Backend must verify the active GEA session.");
assert.ok(backend.includes('serverDb.rpc("consume_ask_quota"'), "Backend must enforce the existing server-side quota.");
assert.ok(policy.includes("EINSTEIN_AGENT_DAILY_PROMPT_LIMIT = 20"), "Daily usage cap must stay bounded.");
assert.ok(!backend.includes("GMAIL") && !backend.includes("Microsoft Graph"), "This release must not expose unimplemented mail connectors.");

console.log("Einstein Agent UI integration and safety contract: PASS");
