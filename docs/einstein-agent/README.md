# Einstein Agent — guarded MVP

## Purpose

Einstein Agent is the general-purpose assistant layer for Einstein Minds. The first backend slice reuses the existing public, read-only Einstein MCP catalogue and the same allowlisted Groq-compatible inference provider already used by Einstein Tutor. It does not introduce a separate OpenAI API account or new model-provider secret.

## MVP capabilities

- Answer learning questions.
- Search published public learning resources.
- Retrieve public curriculum overview, profiles and source-linked progression observations.
- Explain evidence and review status returned by the catalogue.
- Triage batches of email text a user explicitly pastes into the Agent, grouping messages by urgency and next action. This is analysis only; no actual mailbox messages or labels are changed.
- Draft email replies from text a user explicitly pastes into the Agent; no mailbox connection is needed for this draft-only help.
- A separate, admin-only Hostinger Mail module is implemented behind its own disabled feature flag. It is hard-scoped to `hello@einsteinminds.com`, can list inbox messages, prioritize up to ten messages using the existing AI provider, and save a reply to Drafts. It never sends, forwards, moves, labels, archives or deletes mailbox messages.
- Summarize user-provided text and help plan tasks; the Agent does not create external tasks or change connected services.

## Explicit non-capabilities in this release

This endpoint does not connect to Gmail, Outlook, calendars, personal files, billing, private learner records or institutional records. Email triage/reply help uses only text the user chooses to paste; triage is analysis only, and the Agent cannot read an inbox, change message labels, move or archive mailbox messages, send or forward email, schedule meetings, delete data, or perform external writes. Live email and calendar modules require separate provider OAuth, per-user token storage, least-privilege scopes, audit logging, approval flows and dedicated tests.

## Architecture

- Supabase Edge Function: `einstein-agent`
- Identity: validates the caller's Supabase access token with Auth and checks the active GEA session/closure hold.
- Orchestration: bounded tool loop using the existing Groq-compatible chat-completions provider.
- Knowledge: existing Einstein Minds public MCP endpoint.
- Tool boundary: exact allowlist of eight read-only public catalogue tools.
- No conversation is persisted by this endpoint. User-provided text is sent to the configured AI provider for processing; users should not paste passwords, access tokens or highly sensitive information.
- Usage controls: reuses the existing service-side `consume_ask_quota` RPC and `private.ask_usage_daily` counter. Non-admin pilot users have a maximum of 20 Einstein Agent prompts per local day, shared with the existing free Ask Einstein daily allowance; trusted server-side administrators are exempt. No new table or migration is introduced. Missing quota service fails closed.
- Cost controls: reuses `GROQ_API_KEY` (or existing `LLM_API_KEY`) and the allowlisted `LLM_BASE_URL`; default model is the existing Tutor economical tier `openai/gpt-oss-20b`. An optional `EINSTEIN_AGENT_MODEL` override must identify a model supported by the existing provider.

## Required configuration before any pilot

- `EINSTEIN_AGENT_ENABLED=true` — explicit opt-in; otherwise the endpoint returns 503.
- Existing `GROQ_API_KEY` or `LLM_API_KEY`.
- Existing `LLM_BASE_URL`, if configured, must pass the existing Groq-only endpoint allowlist.
- Standard `SUPABASE_URL` and `SUPABASE_ANON_KEY` are supplied to Supabase Edge Functions.

No secret values are committed and no provider secret needs to be added. Reuse does not guarantee zero usage charges; apply the existing provider's account limits and monitoring. This change does not deploy the function or enable the feature.

## Release gates

Before a controlled pilot:
1. Run the Deno type-check and policy tests in CI.
2. Confirm current provider quota and any usage cost.
3. Confirm the shared per-user daily quota counter is present in the target environment and add request monitoring/alerting.
4. Deploy to an isolated test environment with synthetic accounts and verify the active GEA session guard.
5. Verify authentication, CORS, MCP tool allowlisting, timeouts, error containment and privacy settings.
6. Connect a UI only after the endpoint contract and pilot tests pass.

Email integration rollout:

- The first direct mailbox integration targets the existing Hostinger mailbox rather than Gmail OAuth. It uses the official [Hostinger Mail API](https://api.mail.hostinger.com/) and the current owner mailbox only.
- Create a Hostinger Mail API token scoped only to mailbox `hello@einsteinminds.com`. Hostinger API tokens grant broad mailbox API capability, so keep the token server-side and treat it as a high-value secret. The Agent endpoint exposes only read, AI triage and draft-creation operations.
- Enter the token as the `HOSTINGER_MAIL_API_TOKEN` Supabase Edge Function secret using the Supabase Dashboard's secure secret entry flow. Never commit it or paste it into chat. Then review privacy disclosures and controlled-access tests before enabling `EINSTEIN_AGENT_MAIL_ENABLED=true`.
- The UI tells the owner that message content is processed by the existing configured AI provider for triage and reply drafting. No mailbox content is stored as Agent conversation history.
- Reply generation writes to Drafts only. The mailbox owner must review and send from Hostinger. No send, forward, move, archive, label or delete API is exposed.
- Do not change Hostinger DNS, MX, SPF, DKIM or DMARC records. No Cloudflare Email Routing or workers.dev email setup is needed for this path.
- Gmail OAuth, Outlook/Microsoft Graph, calendars, private learner records, and external write actions remain separate future phases requiring their own approved scopes, security design and tests.

## Rollout rule

Do not set the feature flag in production as part of this PR. Keep Einstein Agent disabled until owner-approved usage limits, isolated tests, durable rate limiting and the user-facing approval experience are complete.
