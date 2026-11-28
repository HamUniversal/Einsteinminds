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

## Blocking issue before merge to main

The release branch's index.html is a zero-byte file (blob SHA da66255d9c611f9a74dc73075d2ba88ef2420438). The exact live dashboard source and its complete asset set have not been added to this branch. GitHub main contains an older prototype and is not an acceptable source for replacing the live page.

Do not merge this branch to main and do not trigger Hostinger deployment until the current production HTML and every referenced asset have been exported from Hostinger, committed, and browser-tested.

## No production mutations in this synchronization

No database migration, schema, RLS policy, Edge Function deployment, secrets, Auth settings, or Hostinger files were changed. This change only archives the already-deployed Edge Function source and documents the verified production state.
