import {
  canGrantEligibility,
  normalizeAgeStatus,
  normalizeJurisdiction,
  normalizeWidgetStatus,
  trustedWidgetUrl,
  verifyWebhookSignature,
} from "./kid-age-assurance.mjs";

Deno.test("normalizes supported jurisdiction codes", () => {
  if (normalizeJurisdiction("us-ca") !== "US-CA") throw new Error("US-CA should normalize");
  if (normalizeJurisdiction("gb") !== "GB") throw new Error("GB should normalize");
  if (normalizeJurisdiction("US-CALIFORNIA") !== null) throw new Error("Long region should fail");
  if (normalizeJurisdiction("US/CA") !== null) throw new Error("Path-like value should fail");
  if (normalizeJurisdiction("https://evil.example") !== null) throw new Error("URL should fail");
});

Deno.test("accepts only documented k-ID widget outcomes", () => {
  if (normalizeWidgetStatus("pass") !== "PASS") throw new Error("PASS should normalize");
  if (normalizeWidgetStatus("IN_CHALLENGE") !== "IN_CHALLENGE") throw new Error("Challenge should normalize");
  if (normalizeWidgetStatus("APPROVED") !== null) throw new Error("Unknown state must fail closed");
});

Deno.test("accepts only coarse k-ID age categories", () => {
  if (normalizeAgeStatus("LEGAL_ADULT") !== "LEGAL_ADULT") throw new Error("Adult category missing");
  if (normalizeAgeStatus("DIGITAL_MINOR") !== "DIGITAL_MINOR") throw new Error("Minor category missing");
  if (normalizeAgeStatus("2001-01-01") !== null) throw new Error("Date of birth must not be accepted");
});

Deno.test("allows only the provider widget host", () => {
  if (!trustedWidgetUrl("https://family.k-id.com/widget?token=opaque")) throw new Error("Provider URL should pass");
  if (!trustedWidgetUrl("https://family.test.k-id.com/widget?token=opaque")) throw new Error("Test provider URL should pass");
  if (trustedWidgetUrl("https://evil.example/widget?token=opaque")) throw new Error("Foreign host must fail");
  if (trustedWidgetUrl("http://family.k-id.com/widget")) throw new Error("HTTP must fail");
});

Deno.test("verifies timestamped HMAC-SHA256 webhook signatures", async () => {
  const secret = "test-webhook-secret";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ eventType: "Test", data: { id: "c9b1a8b2-7d1a-4c9e-8d7e-e6ab28c95123" } });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signatureBytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + body));
  const signature = Array.from(new Uint8Array(signatureBytes)).map((v) => v.toString(16).padStart(2, "0")).join("");
  if (!await verifyWebhookSignature(body, timestamp, signature, secret)) throw new Error("Valid signature should pass");
  if (await verifyWebhookSignature(body, timestamp, signature, "wrong-secret")) throw new Error("Wrong secret must fail");
  if (await verifyWebhookSignature(body, String(Number(timestamp) - 900), signature, secret)) throw new Error("Stale signature must fail");
});

Deno.test("grants eligibility only for active independent-age assurance and valid account types", () => {
  if (canGrantEligibility("learner_minimum_age", "DIGITAL_MINOR", true, false)) throw new Error("A digital minor requires provider-confirmed guardian consent");
  if (!canGrantEligibility("learner_minimum_age", "DIGITAL_MINOR", true, false, "approved")) throw new Error("A digital minor may pass after the guardian challenge is approved");
  if (!canGrantEligibility("learner_minimum_age", "LEGAL_ADULT", true, false)) throw new Error("Adult learner status should pass");
  if (!canGrantEligibility("adult_role_minimum_age", "LEGAL_ADULT", true, false)) throw new Error("Adult role must require legal-adult status");
  if (canGrantEligibility("adult_role_minimum_age", "DIGITAL_YOUTH", true, false)) throw new Error("A youth cannot be approved for an adult role");
  if (canGrantEligibility("learner_minimum_age", "DIGITAL_MINOR", false, false)) throw new Error("Age assurance policy must be enabled");
  if (canGrantEligibility("learner_minimum_age", "DIGITAL_MINOR", true, true)) throw new Error("Supervised accounts cannot use the independent path");
  if (canGrantEligibility("unknown", "LEGAL_ADULT", true, false)) throw new Error("Unknown account type must fail closed");
});
