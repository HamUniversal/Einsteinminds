# Hostinger retention evidence for R42 account closure — 21 December 2026

**Scope:** read-only provider inventory and public-policy review for the production Node.js website `einsteinminds.com`.
**Environment:** Hostinger hosting account attached to the website. No log contents, files, databases, backups, deployment settings or account data were changed.
**Status:** inventory/policy evidence only; no Hostinger adapter or per-learner deletion receipt is integrated into the R42 outbox.

## Provider inventory observed

The connected Hostinger API returned one enabled website matching `einsteinminds.com`, identified as a Node.js website.

Read-only backup inventory for the associated hosting account returned file and database snapshots, with both scheduled and manual origins. The newest listed snapshots were created on 20 December 2026. The list included:
- a whole-account files archive;
- two database snapshots for the account's two listed databases;
- scheduled snapshots and manual snapshots dated 15 and 18 December 2026.

The API's read-only backup-requests and restore-history calls both returned empty lists at the time of inspection: no pending backup request and no recorded restore in the returned history. No restore was started.

The backup API provides snapshot identifiers, names, types, origins, timestamps and sizes, but the returned record does not provide a per-snapshot expiry timestamp or distinguish the scheduled cadence (daily vs weekly). The full snapshot list should therefore be preserved as an inventory input; do not manufacture an individual expiry date from the `origin=scheduled` label alone.

## Public provider retention policy

Hostinger's current support guidance states:
- daily website backups are retained for 7 days;
- weekly website backups are retained for 6 weeks;
- older daily/weekly backups are permanently removed and are no longer available for backup or restore after those periods;
- website access logs are retained for up to 7 days and include request time, visitor IP, country, requested URL, status and user-agent;
- Node.js runtime logs show the latest deployment only; each redeploy starts a fresh runtime log, and the runtime log grows until it reaches 5 MB, after which the full file can be inspected or logs cleared;
- Hostinger's privacy policy allows some residual personal-data copies to remain in backup systems for a limited period and allows certain safety/fraud-prevention data to be retained for up to one year in applicable cases. It also says some log records may remain but be disassociated from personal identifiers.

Official references:
- Backup retention and download: https://www.hostinger.com/support/5981435-how-to-download-backups-at-hostinger/
- Daily backup policy: https://www.hostinger.com/support/1665153-how-to-activate-daily-backups-in-hostinger/
- Website access log retention and fields: https://www.hostinger.com/support/how-long-hostinger-keeps-website-access-logs/
- Node.js runtime-log scope and behavior: https://www.hostinger.com/support/how-to-use-node-js-runtime-logs-at-hostinger/
- Hostinger privacy policy, residual backup/log retention: https://www.hostinger.com/legal/privacy-policy

## R42 lifecycle treatment

1. **Runtime access logs:** record the provider's 7-day maximum retention as a policy-level retention basis. A per-learner deletion request cannot remove a shared access-log record safely without Hostinger's supported redaction/deletion capability; normal provider expiry must be recorded and independently evidenced.
2. **Node.js runtime logs:** do not infer a fixed retention duration. They are deployment-scoped, latest-deployment-only in the documented UI, and may contain request/stack details. The worker needs a log-disposition adapter and evidence of the active deployment/log lifecycle; it must not clear shared logs as a proxy for deleting one learner.
3. **Scheduled backups:** inventory all files/database snapshot identifiers for each closure. Apply the 7-day or 6-week expiry only after Hostinger has independently labelled the snapshot cadence or confirmed the specific expiry. Until then, keep the category blocked/retained and do not claim erasure from backup media.
4. **Manual backups:** the returned inventory includes manual snapshots. The retrieved public retention guidance specifies daily and weekly backup windows but does not establish the exact deletion date for each manual snapshot. Their expiry must be confirmed with Hostinger or a later inventory read-back. Do not delete an entire account backup to satisfy one learner's request.
5. **Residual provider copies:** any separate contractual/legal retention must be represented as retained data, with an applicable legal/retention basis, and excluded from an "all data erased" claim.

## Release consequence

This evidence narrows the Hostinger portion of the retention model but does not close the R42 external-provider gate. The account-closure outbox still has no Hostinger API adapter, no per-closure evidence bridge and no independently captured post-expiry deletion receipt. The category remains fail-closed until those controls are implemented and their operation is read back. No production data or hosting resource was changed.
