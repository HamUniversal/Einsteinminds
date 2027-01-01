# Einstein Agent — Hostinger mail bridge

This Cloudflare Worker is an isolated HTTP relay for the existing Hostinger mailbox. It does not use Cloudflare Email Routing and does not require changing the domain's Hostinger nameservers, MX, SPF, DKIM or DMARC records.

## Routes

- `GET /health` reports worker availability and whether the approved staging relay URL is configured.
- `POST /hostinger` accepts only Hostinger `message.received` events for `hello@einsteinminds.com`, enforces a 64 KiB payload bound, and relays the unchanged JSON and Bearer authorization header to the exact approved Supabase staging Edge Function.

## Required binding

Set `SUPABASE_MAIL_WEBHOOK_URL` as a non-secret Worker variable to:

`https://ndbqwonnbxhrcgzhnulb.supabase.co/functions/v1/hostinger-mail-webhook`

The receiver must independently validate the Hostinger webhook Bearer secret. The Worker does not log or persist message content, and never treats a forwarded event as authenticated merely because it passed the Worker.

## Not yet enabled

- No Hostinger webhook has been created or activated.
- No Hostinger Mail API token or webhook secret has been stored.
- No inbox is currently read, moved, labelled, drafted or sent by this Worker.
- No domain DNS, custom domain, nameserver, Email Routing or main website setting is changed.
- Do not point Hostinger at this Worker until the staging receiver is deployed, its secret is stored securely and a synthetic webhook test passes.

Hostinger's initial webhook event contains message metadata and a truncated snippet; retrieving the full message requires the separately scoped Hostinger Mail API token and a server-side read flow. Keep this token out of Git and out of browser code.
