# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 5.0.0 (production `main`) | ✅ Active |

The root dashboard is the production application. The preserved `/classic/` workspace and draft branches are not substitutes for the current production build.

## Reporting a Vulnerability

**Do not open a public issue for a security vulnerability.**

Email **Hello@einsteinminds.com** with:
- A concise description of the issue
- Steps to reproduce, where safe
- The affected URL, route or component
- The potential impact

Please do not include passwords, access tokens, private keys, learner records or other sensitive personal information in an initial report. We will acknowledge reports as promptly as possible. No response-time or remediation-time guarantee is made by this policy.

## Child Safety

Safeguarding failures affecting a learner's safety, privacy or wellbeing should be reported through the same private channel. Include only the minimum information needed to explain the concern.

## Security Model and Current Implementation Notes

- **Data minimization:** Collect and retain only the information a feature needs. Actual data handling is feature-specific and must be checked against the relevant frontend and backend implementation.
- **Cloud and browser storage:** Einstein Minds uses Supabase for account, authenticated application and server-side AI workflows. Some preferences and temporary state may also be stored in the browser. Do not assume that all application data stays only in localStorage or that no server-side storage exists.
- **COPPA 2026** Verifiable Parental Consent before unlocking AI features for under-13s.
- **Document attachments:** Supported files are parsed in the browser; the original file is not uploaded to Einstein Minds. Extracted text is sent with the user's prompt to the authenticated Agent and configured AI provider. The extract is held temporarily in page memory and is not added to the saved chat transcript; it is cleared when leaving Ask, switching conversations or removing the attachment. Provider-side processing is subject to the provider's applicable terms.
- **Credential handling:** Private service-role keys and AI provider credentials belong in managed server environment variables. They must not be placed in browser HTML/JavaScript, public repositories or client-visible settings. Browser code may use only the intended public Supabase key.
- **Production response headers:** The deployed `.htaccess` defines protections including `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` and HTTPS HSTS. These rules should be confirmed against the live response after deployment.
- **Content Security Policy:** The repository's `.htaccess` does not define a Content-Security-Policy header. The Netlify configuration is not the active Hostinger production header source. Do not claim that a CSP is enforced unless a live production response confirms it. Any CSP addition must be tested against the application's inline scripts/styles and required service connections before enforcement.
- **Deployment configuration:** Hostinger is the production host. Netlify-specific configuration must not be cited as proof of production security controls.

## Responsible Disclosure

Please allow the team a reasonable opportunity to investigate and remediate a report before publicly disclosing technical details. Do not access, modify, download or share another person's data while validating a suspected issue.

## Scope Note

This policy is a repository security contact and implementation note. It is not a penetration-test report, a legal opinion, a regulatory certification or a guarantee that every third-party component has been independently assessed.
