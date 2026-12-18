import fs from "node:fs";

const sourcePath = "supabase/functions/paypal-webhook/index.ts";
const source = fs.readFileSync(sourcePath, "utf8");
const failures = [];
const passes = [];

function before(first, second, message) {
  const a = source.indexOf(first);
  const b = source.indexOf(second);
  if (a < 0 || b < 0 || a >= b) failures.push(message);
  else passes.push(message);
}

before(
  "const token=await paypalToken();if(!await verify(token,event,req.headers))",
  'admin.from("paypal_webhook_events").select("event_id")',
  "PayPal signature verification occurs before the event-ledger lookup",
);
before(
  "const token=await paypalToken();if(!await verify(token,event,req.headers))",
  'new Response("Already processed",{status:200})',
  "No duplicate-delivery acknowledgment is returned before signature verification",
);
before(
  "const token=await paypalToken();if(!await verify(token,event,req.headers))",
  "const type=String(event.event_type)",
  "Business event handling starts only after signature verification",
);
before(
  "const type=String(event.event_type)",
  'admin.from("paypal_webhook_events").insert({event_id:event.id,event_type:type})',
  "The completion ledger write remains after business processing",
);

if (/admin\.from\(["']paypal_webhook_events["']\)[\s\S]{0,180}\.select\(["']event_id["']\)[\s\S]{0,180}if\(seen\)/.test(source.slice(0, source.indexOf("const token=await paypalToken()")))) {
  failures.push("A pre-verification event-ledger lookup remains");
} else {
  passes.push("No event-ledger lookup precedes PayPal verification");
}

for (const item of passes) console.log("PASS  " + item);
for (const item of failures) console.error("FAIL  " + item);
console.log(`PayPal webhook verification-order test: ${passes.length} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
