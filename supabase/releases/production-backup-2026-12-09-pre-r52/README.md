# Production Agent backup — before R52

- Snapshot date: 2026-12-09
- Project: `fxxjainrhtdezyzbqynn` (Einsteinminds production)
- Agent version: 66
- Agent tutor-preview version: 54
- Both pre-release deployment fingerprints: `62f1b7f8085348e6bbd9063388dd522bc19ad7c7fbcb76a317740f4520c8093c`
- Both functions were verified byte-identical before replacement.
- Both functions had `verify_jwt=true`.
- Shared helper files were checked against the repository and are unchanged.
- This branch is a rollback archive only; it is not a production deployment.

Restore the `source/index.ts` files to the corresponding Edge Functions and preserve the three shared helper files.