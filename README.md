# Einstein Minds — production source and operations record

**Last reconciled:** 18 December 2026  
**Production:** https://einsteinminds.com/#/home  
**www:** https://www.einsteinminds.com/#/home  
**Repository:** https://github.com/HamUniversal/Einsteinminds  
**Production branch:** `main`  

**Current system architecture:** [Production architecture — current and target state](docs/PRODUCTION_ARCHITECTURE_CURRENT_AND_TARGET_2026-12-18.md). This is the canonical as-built map for Hostinger production, the browser SPA, Supabase Auth/Postgres/Edge Functions, provider routes, and the staged institutional/lifecycle target architecture.

This repository is the source of truth for the production Einstein Minds application. The production app is the single-page dashboard at the repository root (`index.html`); the older workspace remains separately preserved at `/classic/`.

The full dated production baseline, route map, runtime inventory, database summary, AI/payment flow, architecture workstreams and release invariants are maintained in the linked architecture document. Do not use the former `docs:ARCHITECTURE.md` prototype description as the current system design.
