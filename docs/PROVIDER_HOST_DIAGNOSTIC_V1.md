# Provider host diagnostic v1

**Purpose:** Verify the configured primary AI provider destination without returning credentials or contacting the provider.

## Security properties

- Requires a signed-in session verified with Supabase Auth and a trusted administrator role.
- Returns only `provider_host` and `allowlist_approved`.
- Never reads provider API keys or the service-role key.
- Never sends an outbound request.
- Uses `Cache-Control: no-store`.
- Uses the strict shared provider URL parser: production approves only the canonical HTTPS Groq endpoint; the one HTTP exception is the exact internal CI mock URL and requires an explicit CI-only opt-in.
- Rejects redirects at the inference routes when the Agent guard is introduced as a separate, reviewed change.

## Endpoint

`POST /functions/v1/provider-host-diagnostic`

The handler verifies the bearer token, then checks the trusted administrator gate, then evaluates the configured `LLM_BASE_URL`. The response is intentionally limited to:

- `provider_host`: parsed hostname only (empty for malformed URLs).
- `allowlist_approved`: whether the URL satisfies the strict primary-provider allowlist.

The handler does not expose the configured URL, username, password, port, path, query, fragment, provider keys, or other environment values.

## Release status

This PR adds source, unit tests, boundary regression tests, and release CI checks only. It does not deploy the Edge Function or change existing production AI routing. Deployment and administrator invocation are separate operational steps after the source PR passes review and CI.
