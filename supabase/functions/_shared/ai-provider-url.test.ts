import { getPrimaryProviderHostname, resolvePrimaryProviderBaseUrl } from "./ai-provider-url.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

Deno.test("primary provider defaults to the exact Groq API endpoint", () => {
  const result = resolvePrimaryProviderBaseUrl(undefined);
  assert(result.ok, "Default Groq endpoint should be accepted.");
  assert(result.provider === "groq", "Default provider should be Groq.");
  assert(result.base === "https://api.groq.com/openai/v1", "Default base URL must be canonical.");
});

Deno.test("primary provider accepts canonical Groq URL with a trailing slash", () => {
  const result = resolvePrimaryProviderBaseUrl(" https://api.groq.com/openai/v1/// ");
  assert(result.ok && result.base === "https://api.groq.com/openai/v1",
    "Trailing slashes and surrounding whitespace should normalize safely.");
});

Deno.test("primary provider rejects non-Groq hosts and lookalike hostnames", () => {
  const candidates = [
    "https://example.com/openai/v1",
    "https://api.groq.com.evil.test/openai/v1",
    "https://evil-api.groq.com/openai/v1",
    "https://api.groq.com./openai/v1",
    "http://api.groq.com/openai/v1",
    "https://api.groq.com:8443/openai/v1",
    "https://user:pass@api.groq.com/openai/v1",
    "https://api.groq.com/openai/v1?redirect=https://evil.test",
    "https://api.groq.com/openai/v1#fragment",
    "https://api.groq.com/v1",
  ];
  for (const candidate of candidates) {
    const result = resolvePrimaryProviderBaseUrl(candidate);
    assert(!result.ok, "Unsafe provider URL was accepted: " + candidate);
  }
});

Deno.test("provider URL rejects empty delimiters and parser-normalized authority or path tricks", () => {
  const rejected = [
    "https://api.groq.com/openai/v1?",
    "https://api.groq.com/openai/v1#",
    "https://@api.groq.com/openai/v1",
    "https://api.groq.com/openai/v1/%2e%2e/v1",
    "https://api.groq.com/openai/v1/../v1",
    "https://api.groq.com/openai/v1" + String.fromCharCode(92) + "evil",
    "https://api.groq.com" + String.fromCharCode(92) + "@evil.test/openai/v1",
    "https://api.groq.com\n/openai/v1",
    "https://api.groq.com\t/openai/v1",
    "https://api.groq.com:0443/openai/v1",
  ];
  for (const candidate of rejected) {
    const result = resolvePrimaryProviderBaseUrl(candidate);
    assert(!result.ok, "Ambiguous or parser-normalized provider URL was accepted: " + candidate);
  }
});

Deno.test("explicit HTTPS port 443 is normalized and accepted", () => {
  const result = resolvePrimaryProviderBaseUrl("https://api.groq.com:443/openai/v1");
  assert(result.ok && result.base === "https://api.groq.com/openai/v1",
    "The default HTTPS port should normalize to the canonical endpoint.");
});

Deno.test("local mock is rejected unless the explicit CI opt-in is true", () => {
  const result = resolvePrimaryProviderBaseUrl("http://kong:8000/functions/v1/mock-openai");
  assert(!result.ok && result.reason === "https_required",
    "Local mock HTTP must be rejected without the CI opt-in.");
});

Deno.test("explicit CI opt-in permits only the exact internal mock endpoint", () => {
  const accepted = resolvePrimaryProviderBaseUrl(
    "http://kong:8000/functions/v1/mock-openai",
    true,
  );
  assert(accepted.ok && accepted.provider === "local_mock",
    "The exact internal mock endpoint should be accepted for CI.");

  const rejected = [
    "http://kong:8000/functions/v1/mock-openai/extra",
    "http://localhost:8000/functions/v1/mock-openai",
    "http://127.0.0.1:8000/functions/v1/mock-openai",
    "http://kong:8001/functions/v1/mock-openai",
  ];
  for (const candidate of rejected) {
    const result = resolvePrimaryProviderBaseUrl(candidate, true);
    assert(!result.ok, "A non-exact local mock URL was accepted: " + candidate);
  }
});

Deno.test("administrator hostname diagnostics return only a hostname", () => {
  assert(getPrimaryProviderHostname(undefined) === "api.groq.com",
    "The default provider hostname should be visible to the administrator.");
  assert(getPrimaryProviderHostname("https://custom.example/path?token=hidden#fragment") === "custom.example",
    "Diagnostics should return only the host, not path, query or fragment.");
  assert(getPrimaryProviderHostname("https://operator:secret@custom.example:8443/api") === "custom.example",
    "Diagnostics must never return URL credentials or a custom port.");
  assert(getPrimaryProviderHostname("not a valid URL") === "",
    "Malformed URLs must not produce a host label.");
});
