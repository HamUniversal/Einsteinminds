import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import {
  canGrantEligibility,
  normalizeJurisdiction,
  trustedWidgetUrl,
  verifyWebhookSignature,
} from "../supabase/functions/_shared/kid-age-assurance.mjs";

const entry = fs.readFileSync("supabase/functions/kid-age-assurance/index.ts", "utf8");
assert.ok(!entry.includes("netlify.app"), "The staging age-assurance allowlist must not retain the abandoned Netlify preview origin.");
assert.ok(entry.includes("https://just-darkgray-otter-89.hostingersite.com"), "Keep the currently recorded staging host origin until a reviewed replacement is approved.");
assert.ok(entry.includes('auth.auth.getUser(token)'), "Interactive learner requests must resolve the bearer token through Supabase Auth.");
assert.ok(entry.includes('verifyWebhookSignature(rawBody, timestamp, signature, secret)'), "Webhook actions must use signed raw-body verification.");

assert.equal(normalizeJurisdiction("us-ca"), "US-CA");
assert.equal(normalizeJurisdiction("https://evil.example"), null);
assert.equal(trustedWidgetUrl("https://family.k-id.com/widget/abc") !== null, true);
assert.equal(trustedWidgetUrl("https://evil.example/widget/abc"), null);
assert.equal(canGrantEligibility("learner_minimum_age", "DIGITAL_MINOR", true, false, "unknown", false), false);
assert.equal(canGrantEligibility("learner_minimum_age", "DIGITAL_MINOR", true, false, "approved", false), true);
assert.equal(canGrantEligibility("adult_role_minimum_age", "LEGAL_ADULT", true, false, "unknown", false), false);
assert.equal(canGrantEligibility("adult_role_minimum_age", "LEGAL_ADULT", true, false, "unknown", true), true);

const secret = "ci-only-webhook-secret";
const timestamp = String(1_800_000_000);
const body = JSON.stringify({ eventType: "Session.Delete", data: { id: "12345678-1234-4123-8123-123456789012" } });
const signature = createHmac("sha256", secret).update(timestamp + body).digest("hex");
assert.equal(await verifyWebhookSignature(body, timestamp, signature, secret, 1_800_000_000), true);
assert.equal(await verifyWebhookSignature(body + " ", timestamp, signature, secret, 1_800_000_000), false);
assert.equal(await verifyWebhookSignature(body, timestamp, signature, secret, 1_800_000_301), false);
assert.equal(await verifyWebhookSignature(body, timestamp, signature.slice(2), secret, 1_800_000_000), false);
assert.equal(await verifyWebhookSignature(body, timestamp, signature, "", 1_800_000_000), false);

console.log("PASS: staging age-assurance removes the abandoned origin, requires Supabase Auth for learner actions, and enforces timestamped HMAC provider webhooks and trusted eligibility rules.");
