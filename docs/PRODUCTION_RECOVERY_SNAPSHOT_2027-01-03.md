# Production recovery snapshot — 2027-01-03

## What was captured

A read-only provider readback of Production project `fxxjainrhtdezyzbqynn` (us-west-2) captured all **18 active Supabase Edge Functions** on 2027-01-03. The archive is under:

`supabase/releases/production-edge-functions-2027-01-03/`

- `manifest.json` lists the 18 slugs, deployed versions, `verify_jwt` settings, provider bundle SHA-256 values and the three source-bundle Git blob hashes.
- `source-bundle-01.json`, `source-bundle-02.json` and `source-bundle-03.json` contain the exact source files returned by the provider.
- `scripts/test-production-edge-function-recovery-bundle.mjs` verifies the chunk Git blob hashes, manifest consistency, function/file counts, source lengths and common credential patterns.
- The release validator requires the snapshot and executes the integrity test.

No Production function was redeployed or changed during this capture. Common hard-coded credential patterns were checked and none were found. The bundle intentionally excludes environment secret values.

## Independently read Hostinger configuration

Read-only Hostinger readback on 2027-01-03 found:

- Production site: `einsteinminds.com`, Node.js 22, application type `other`, npm, Git source `HamUniversal/Einsteinminds` / `main`.
- The current published build was completed from commit `5e2111286331fb1a520c9d36a4ac265809e3f073`.
- Hostinger Node.js environment-variable listing returned an empty list.
- Two account MySQL databases exist: `u715692369_db_Lez7SWWI` and `u715692369_TheSuperTalent`.
- No subdomains are configured.
- SSL is active with HTTPS redirect; CDN and server cache are enabled.
- Restore history is empty.

The January 2 Hostinger snapshots remain available (file snapshot `6b35c310`; database snapshots `e86286a8` and `14b07dec`). Hostinger's restore API overwrites the original account paths/databases; no restore was run.

## What this snapshot does not prove

This is current Edge Function source preservation and a Hostinger configuration inventory—not an isolated restore. It does not include:

- Supabase project settings, Auth provider/SMTP configuration, Realtime, Cron, Vault or other project configuration.
- Supabase Edge Function secret values or environment settings.
- External processor state, runtime-log provider retention or provider-specific data recovery.
- The encrypted December 27 Supabase database/Auth/Storage package's contents, because its AES-256 disk image remains locked and its passphrase was not present in the connected recovery folder.
- Restoration of the application database, Auth identities/sessions, Storage metadata or object bytes, Hostinger files/databases, function deployments or DNS/SSL.

No third active Supabase restore project is available within the current Free-plan project limit. No paid resource was created, no Hostinger restore was run, and no Production data or configuration was changed.

## Acceptance still required

A complete disaster-recovery pass still requires unlocking and verifying the encrypted Supabase package, restoring database/Auth/Storage into a genuinely isolated compatible target, reconstructing secrets and project settings securely, restoring the Hostinger app/files/databases without touching Production, deploying the exact 18 function bundles with verified environment settings, testing DNS/SSL and external dependencies, and recording independent post-restore checksums and functional results.

**Status: source/configuration inventory improved; full isolated platform restore not passed.**
