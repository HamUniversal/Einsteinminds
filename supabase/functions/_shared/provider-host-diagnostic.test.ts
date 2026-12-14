import { buildPrimaryProviderHostDiagnostic, extractBearerToken } from "./provider-host-diagnostic.mjs";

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

Deno.test("bearer token extraction accepts standard Authorization headers", () => {
  const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature";
  assert(extractBearerToken("Bearer " + token) === token, "A standard Bearer token should be extracted.");
  assert(extractBearerToken("bearer   " + token) === token, "Bearer scheme matching should be case-insensitive.");
});

Deno.test("bearer token extraction rejects missing or non-Bearer credentials", () => {
  assert(extractBearerToken(null) === "", "Null authorization must be rejected.");
  assert(extractBearerToken("") === "", "Empty authorization must be rejected.");
  assert(extractBearerToken("Basic abc123") === "", "Non-Bearer credentials must be rejected.");
  assert(extractBearerToken("Bearer   ") === "", "Empty Bearer credentials must be rejected.");
});
