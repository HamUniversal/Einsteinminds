# Production release record — 2026-11-28

## Verified deployment

- Website: https://einsteinminds.com/
- Supabase project: fxxjainrhtdezyzbqynn
- Production Edge Function: agent v46, ACTIVE, verify_jwt=true
- Production agent source SHA-256: fa735aaed10aab832df633ffb14dcfd7007bd89706fd308eb73eebd78efbd6c7
- Preview function: agent-tutor-preview v34, ACTIVE; identical source SHA-256 to production agent.
- Rollback function: agent-rollback-v45 v1, ACTIVE, verify_jwt=true
- Rollback source SHA-256: dff6f036496bdde1390669a246270cdad9e4ff73a623c077eb342d1ae18aa2f0
- Archived source: supabase/functions/agent/index.ts (139,552 characters)
- Archived rollback source: supabase/functions/agent-rollback-v45/index.ts (31,601 characters)

## Live browser verification

A fresh TinyFish browser session with a cache-busting query loaded the newer dashboard, not the classic 13-section workspace. The sidebar included Home, Explore Knowledge, Learning Games, Ask Einstein, Portfolio, Discover Me, Assessment, Focus & Wellbeing, Plans and Settings. A separate Classic Workspace link pointed to /classic/index.html. The page showed a guest preview countdown and sign-in/create-account gate. No data-changing actions were taken.

## GitHub release branch

Branch: `release/r3.4-root-tutor-v46-2026-11-28`

The branch is 10 commits ahead of `main` and 0 commits behind it. Its compared file changes include:
- `.htaccess`
- `auth-route-guard.js`
- `classic/index.html`
- `index.html`
- `resource-network.css`
- production Tutor v46 source
- v45 rollback source
- this release record and README updates

The GitHub file-content endpoint did not return the complete `index.html` body during this audit. This is a retrieval limitation, not proof that the file is empty: GitHub compare reports 13,241 additions and 2,561 deletions for that path. Review the full homepage diff and CI results before merging.

## No production mutations in this synchronization

No database migration, schema, RLS policy, Edge Function deployment, secrets, Auth settings, or Hostinger files were changed. This synchronization archives the already-deployed Edge Function source and records verified production state in GitHub.

## Merge/deployment guard

Keep the PR in draft until the homepage diff and release checks have been reviewed. Do not merge or trigger Hostinger auto-deployment until the branch's frontend source and workflow checks are confirmed to match the live production site.
