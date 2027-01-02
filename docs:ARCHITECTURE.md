# Einstein Minds architecture (legacy pointer)

This file is retained at its historical path for compatibility. Its previous description of Einstein Minds as a zero-dependency, local-storage-only prototype is obsolete and must not be used as the production architecture record.

The canonical, dated system architecture is:

- [Production architecture — current and target state](docs/PRODUCTION_ARCHITECTURE_CURRENT_AND_TARGET_2026-12-18.md)

That document distinguishes:
- the live Hostinger + browser SPA + Supabase production system;
- the verified production Edge Functions and database inventory;
- the separate R42 institutional/learner-evidence staging workstream;
- account export, closure, deletion, and recoverability capabilities that remain incomplete;
- release gates for moving validated work to the live domain.

Revalidate the production host, backend function registry, database schema and GitHub deployment source before treating any dated architecture snapshot as current.
