import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const backend = readFileSync("supabase/functions/einstein-agent-mail/index.ts", "utf8");
const policy = readFileSync("supabase/functions/einstein-agent-mail/policy.mjs", "utf8");
const ui = readFileSync("einstein-agent-mail-ui.js", "utf8");
const workflow = readFileSync(".github/workflows/einstein-agent-mvp.yml", "utf8");

assert.ok(backend.includes('Deno.env.get("EINSTEIN_AGENT_MAIL_ENABLED") !== "true"'), "Mailbox integration must fail closed.");
assert.ok(backend.includes('Deno.env.get("HOSTINGER_MAIL_API_TOKEN")'), "Mailbox API token must come from a server-only secret.");
assert.ok(backend.includes("isTrustedAdmin(user"), "Mailbox access must be restricted to trusted administrators.");
assert.ok(backend.includes("requireActiveGeaSession"), "Mailbox actions must verify the active GEA session.");
assert.ok(backend.includes("https://api.mail.hostinger.com"), "Mailbox traffic must use the official Hostinger Mail API host.");
assert.ok(policy.includes('hello@einsteinminds.com'), "Mailbox must stay fixed to the approved owner mailbox.");
assert.ok(policy.includes('AC13320f0c128ebb04d3a50b845a5f'), "Mailbox resource ID must stay fixed; caller cannot select another mailbox.");
assert.ok(backend.includes('"/drafts"'), "Only the draft endpoint is used for a message write.");
assert.ok(backend.includes('sent: false'), "Draft creation must report that nothing was sent.");
assert.ok(!/action\s*===\s*["'](send|delete|move|archive|forward|label)["']/.test(backend), "No destructive or send actions may be routed.");
assert.ok(!backend.includes('messages_move') && !backend.includes('messages_delete'), "Mailbox mutation endpoints must not be exposed.");
assert.ok(backend.includes("redirect: \"error\""), "Provider requests must not follow redirects.");
assert.ok(backend.includes("Cache-Control"), "Mail responses must be non-cacheable.");
assert.ok(ui.includes('functions.invoke("einstein-agent-mail"'), "UI must call the guarded mailbox Edge Function.");
assert.ok(/Nothing (?:is|was) sent/i.test(ui), "UI must clearly disclose draft-only behavior.");
assert.ok(ui.includes("configured AI provider"), "UI must disclose third-party AI processing of mailbox content.");
assert.ok(!ui.includes('functions.invoke("send-email"'), "UI must not invoke a sending path.");
assert.ok(workflow.includes("supabase/functions/einstein-agent-mail/**"), "Mail integration changes must trigger CI.");
assert.ok(workflow.includes("test-einstein-agent-mail.mjs"), "Mail integration safety checks must run in CI.");

console.log("Einstein Agent mailbox integration and safety contract: PASS");
