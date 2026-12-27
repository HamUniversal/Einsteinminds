# Einstein Minds MCP — read-only release 0.1.0

Einstein Minds MCP exposes a read-only interface for compatible AI applications to retrieve published Einstein Minds learning resources and the Global Curriculum starter catalogue. It runs as a separate Supabase Edge Function and does not alter the website's front-end deployment.

## Current scope

The server exposes eight tools:

- get_curriculum_overview
- list_curriculum_systems
- list_curriculum_profiles
- get_curriculum_profile
- get_original_foundation_pathway
- search_curriculum_progression
- search_learning_resources
- get_learning_resource

The curriculum snapshot contains 18 registered education systems, 35 profiles, 77 source metadata records and 127 source-linked progression observations. It is a starter catalogue, not a completed international K–12 curriculum. Candidate mappings remain proposed/unverified and source rights/educator review are pending. Tool responses retain these review states and jurisdiction limits.

Resource search calls the existing resource-search Edge Function using only the Supabase anon/publishable key. That function queries rows marked is_published=true. The MCP service projects an explicit allowlist of public catalogue fields and never passes through arbitrary database columns.

## Security boundary

This release is intentionally public and read-only:

- No service-role or database-owner key is used.
- No private learner records, account data, assessment attempts, chat history or learning evidence are exposed.
- No write, account lifecycle, billing, school-administration or learner-management tools are registered.
- Host validation allows only the configured project hostname plus the exact Supabase Edge Runtime hostname used inside hosted Edge Functions; browser Origin validation remains limited to Einstein Minds domains.
- Request bodies and returned page sizes are bounded.
- Native MCP clients do not need a browser Origin header.

Because this release exposes only public catalogue content, the MCP endpoint is configured without the Supabase gateway JWT requirement for broad MCP-client compatibility. This is intentionally limited to this public read-only toolset. Before adding user-specific, school-specific or private data, implement OAuth 2.1 authorization, scopes, tenant authorization, audit logging and consent checks. Do not simply add additional database queries to this public endpoint.

## Production deployment

- Project: Einsteinminds
- Project ref: fxxjainrhtdezyzbqynn
- Region: us-west-2
- Edge Function: einstein-mcp
- Production version: 1
- Gateway JWT verification: disabled only for this public read-only endpoint
- Production endpoint:

  https://fxxjainrhtdezyzbqynn.supabase.co/functions/v1/einstein-mcp

The production Edge Function has been deployed from the same eight-file source bundle validated in the isolated Acceptance project. The deployment metadata reports the function ACTIVE. The public discovery card at /.well-known/mcp/server-card.json points to this production endpoint.

Verify the production endpoint with a compatible MCP client or MCP Inspector. Confirm initialization, tools/list, and representative read-only tools/call requests for curriculum overview, curriculum profiles, progression search and published resources. Do not claim a protocol smoke test passed until those production calls have succeeded.

## Example client setup

For a compatible MCP client, use the production endpoint above through its Streamable HTTP connection settings. No private credentials or service-role key belong in a client configuration; this public first release requires no secret token.

## Curriculum data refresh

The function bundles canonical curriculum data under supabase/functions/einstein-mcp/data. Automated tests compare those bundled snapshots with the source files under curriculum/global. When the canonical Global Curriculum release changes, refresh all four bundled files and rerun the MCP tests.

## Next-stage controls

This production release is a public read-only curriculum/resource service. It does not activate learner evidence capture, account export, tenant administration or private learner operations. Before any private or user-specific MCP capability is added, implement and independently verify OAuth 2.1, tenant authorization, permissions, consent, audit logging and data-minimization controls.
