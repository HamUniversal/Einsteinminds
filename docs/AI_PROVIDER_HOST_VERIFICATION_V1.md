# AI provider host verification v1

**Purpose:** Extend the existing owner-only AI health control to identify the configured primary provider hostname and report whether it meets a strict allowlist before any live inference-routing change is made.

## Behaviour

- The existing Agent `health` action remains behind the trusted-administrator check.
- It reports only the parsed hostname (`provider_host`) and a boolean (`allowlist_approved`); it never returns the configured URL, credentials, path, query, fragment, or port.
- An unapproved URL is rejected before the health request is sent.
- The health request uses the approved URL only and sets `redirect: "error"`.
- The shared parser allows only HTTPS `api.groq.com/openai/v1` for production. The sole HTTP exception is the exact internal CI mock URL and requires explicit CI-only opt-in.
- The normal Tutor prompt/routing path is intentionally unchanged in this increment. Enforcing the same allowlist on live inference is a separate step after the configured production hostname has been verified.

## Verification and scope

The production and preview Agent source files remain byte-identical. Unit tests cover hostname parsing, URL normalization tricks, credentials, ports, query/fragment delimiters, path traversal, and the exact CI mock exception. A source-contract test verifies that host disclosure occurs only after the admin gate and that the health probe rejects redirects without altering the normal prompt route.

This PR changes source and CI only. It does not deploy functions, alter secrets, change normal inference routing, modify database objects, or change the Hostinger UI.
