# Einstein Minds MCP — read-only release 0.1.0

Einstein Minds MCP exposes a read-only interface for compatible AI applications to retrieve published Einstein Minds learning resources and the Global Curriculum starter catalogue. It runs as a separate Supabase Edge Function; it does not alter the live website or its front-end deployment.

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

Because this first server exposes only public catalogue content, the MCP endpoint is configured without the Supabase gateway JWT requirement for broad MCP-client compatibility. This does not make private data public: the function does not query or return private data. Before adding user-specific, school-specific or private data, implement OAuth 2.1 authorization, scopes, tenant authorization, audit logging and consent checks. Do not simply add additional database queries to this public endpoint.

## Staging deployment target

- Project: Einsteinminds-R42-Staging
- Project ref: ndbqwonnbxhrcgzhnulb
- Region: us-west-1
- Edge Function: einstein-mcp
- Gateway JWT verification: disabled only for this public read-only endpoint

After the feature-branch CI checks pass, deploy only to staging:

    supabase functions deploy einstein-mcp --project-ref ndbqwonnbxhrcgzhnulb --no-verify-jwt

Do not deploy this feature to the production project as part of this initial build. Verify staging using MCP Inspector or a compatible client at:

    https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/einstein-mcp

The HTTP endpoint uses Streamable HTTP. A successful connection should list all eight tools above. Test curriculum queries and resource searches, and confirm no write tools are present.

## Example client setup

For Claude Code, after staging verification:

    claude mcp add --transport http einstein-minds https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/einstein-mcp

Other compatible MCP clients use the same endpoint through their remote/HTTP MCP connection settings. Do not place private credentials in a client configuration; this public first release requires no secret token.

## Curriculum data refresh

The function bundles canonical curriculum data under supabase/functions/einstein-mcp/data. Automated tests compare those bundled snapshots with the source files under curriculum/global. When the canonical Global Curriculum release changes, refresh all four bundled files and rerun the MCP tests.

## Rollout sequence

1. Review code and tests in the feature pull request.
2. Pass the repository validation workflow.
3. Deploy only to the isolated staging Supabase project.
4. Connect MCP Inspector and a real compatible client; verify tools/list and representative tools/call requests.
5. Review logs and data boundaries before proposing production deployment.
6. Add OAuth 2.1 and tenant/learner permission controls before considering private or user-specific capabilities.

This stage is not a production rollout and does not change the existing Einstein Minds website.
