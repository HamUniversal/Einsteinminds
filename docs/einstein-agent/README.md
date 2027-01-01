# Einstein Agent — guarded MVP

## Purpose

Einstein Agent is the general-purpose assistant layer for Einstein Minds. The first backend slice reuses the existing public, read-only Einstein MCP service instead of duplicating the curriculum and resource catalogue.

## MVP capabilities

- Answer learning questions.
- Search published public learning resources.
- Retrieve public curriculum overview, profiles and source-linked progression observations.
- Explain the evidence and review status returned by the catalogue.

## Explicit non-capabilities in this release

This endpoint does not connect to Gmail, Outlook, calendars, personal files, billing, private learner records or institutional records. It cannot send messages, schedule meetings, delete data, or perform external writes. Email and calendar modules require separate provider OAuth, per-user token storage, least-privilege scopes, audit logging, approval flows and dedicated tests.

## Architecture

- Supabase Edge Function: `einstein-agent`
- Identity: validates the caller's Supabase access token with Auth.
- Orchestration: OpenAI Responses API with the remote MCP tool interface.
- Knowledge: existing Einstein Minds public MCP endpoint.
- Tool boundary: exact allowlist of the eight read-only public catalogue tools.
- Privacy: `store: false`; no conversation persistence in this endpoint.
- Cost control: feature flag defaults off; model name is explicitly configured by the owner.

The OpenAI Responses API's remote MCP tool interface supports trusted public MCP servers, exact tool allowlists, and explicit approval settings. The server is limited here to existing read-only catalogue tools. See https://developers.openai.com/api/docs/guides/tools-connectors-mcp.

## Required configuration before any pilot

Set these Supabase Edge Function secrets only after the owner reviews model/API cost:

- `EINSTEIN_AGENT_ENABLED=true` — explicit opt-in; otherwise the endpoint returns 503.
- `OPENAI_API_KEY` — server-side key; never expose it to the browser.
- `EINSTEIN_AGENT_MODEL` — owner-selected model. No model or spend choice is silently assumed.

The function also requires the standard `SUPABASE_URL` and `SUPABASE_ANON_KEY` environment values supplied to Supabase Edge Functions.

No secret values are committed. This change does not deploy the function or enable the feature.

## Release gates

Before a controlled pilot:
1. Run the Deno type-check and policy tests in CI.
2. Confirm the selected model and expected API spend.
3. Add a durable per-user usage limit and monitoring.
4. Deploy to an isolated test environment with synthetic accounts.
5. Verify authentication, CORS, MCP tool allowlisting, timeouts, error containment and privacy settings.
6. Connect a UI only after the endpoint contract and pilot tests pass.

Before email/calendar functionality:
- Create and verify provider OAuth applications.
- Request only the minimum required Gmail/Calendar or Microsoft Graph scopes.
- Store provider refresh tokens encrypted and per user.
- Add explicit approval for sends, deletes, forwards, invites and other external side effects.
- Add per-user tenant isolation and auditable action receipts.
- Complete provider-specific security and privacy review.

## Rollout rule

Do not set the feature flag in production as part of this PR. Keep Einstein Agent disabled until owner-approved API budget, isolated tests, durable rate limiting, and the user-facing approval experience are complete.
