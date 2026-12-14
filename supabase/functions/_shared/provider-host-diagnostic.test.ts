import { buildPrimaryProviderHostDiagnostic } from "./provider-host-diagnostic.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

Deno.test("host diagnostic accepts the canonical default Groq destination", () => {
  const result = buildPrimaryProviderHostDiagnostic(undefined);
  assert(result.provider_host === "api.groq.com", "The default provider hostname should be reported.");
  assert(result.allowlist_approved === true, "The canonical default provider should be approved.");
  assert(Object.keys(result).sort().join(",") === "allowlist_approved,provider_host",
    "The diagnostic must return only its two documented fields.");
});

Deno.test("host diagnostic reports only a hostname for rejected provider URLs", () => {
  const configured = "https://operator:secret@custom.example:8443/path?token=hidden#fragment";
  const result = buildPrimaryProviderHostDiagnostic(configured);
  const serialized = JSON.stringify(result);
  assert(result.provider_host === "custom.example", "Only the parsed hostname should be returned.");
  assert(result.allowlist_approved === false, "An unapproved provider must fail closed.");
  for (const forbidden of ["operator", "secret", "8443", "/path", "token", "hidden", "fragment"]) {
    assert(!serialized.includes(forbidden), "A sensitive URL component leaked: " + forbidden);
  }
});

Deno.test("host diagnostic rejects parser-normalized and empty-delimiter URLs", () => {
  for (const configured of [
    "https://api.groq.com/openai/v1?",
    "https://api.groq.com/openai/v1#",
    "https://api.groq.com/openai/v1/../v1",
    "https://api.groq.com\n/openai/v1",
    "http://kong:8000/functions/v1/mock-openai",
  ]) {
    const result = buildPrimaryProviderHostDiagnostic(configured);
    assert(result.allowlist_approved === false, "Ambiguous provider URL was approved.");
    assert(!("base" in result), "Raw provider URL must never be returned.");
  }
});

Deno.test("malformed configured destinations produce an empty hostname and fail closed", () => {
  const result = buildPrimaryProviderHostDiagnostic("not a URL");
  assert(result.provider_host === "", "Malformed URL must not produce a hostname.");
  assert(result.allowlist_approved === false, "Malformed URL must not be approved.");
});
