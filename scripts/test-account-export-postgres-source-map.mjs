import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_EXPORT_POSTGRES_READ_SPECS,
  ACCOUNT_EXPORT_POSTGRES_SOURCE_MAP_VERSION,
  getPostgresAccountExportReadSpec,
  projectPostgresAccountExportRows,
} from "../supabase/functions/_shared/account-export-postgres-source-map.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readText = relative => fs.readFileSync(path.join(root, relative), "utf8");
const snapshot = JSON.parse(fs.readFileSync(
  path.join(root, "governance/account-export-postgres-schema-snapshot-v1.json"),
  "utf8"
));
assert.equal(snapshot.schemaOnly, true);
assert.equal(snapshot.rowDataRead, false);
assert.equal(ACCOUNT_EXPORT_POSTGRES_SOURCE_MAP_VERSION, "1.0.0");
assert.equal(ACCOUNT_EXPORT_POSTGRES_READ_SPECS.length, 10);

const snapshotByTable = new Map(snapshot.tables.map(table => [table.schema + "." + table.table, table]));
for (const spec of ACCOUNT_EXPORT_POSTGRES_READ_SPECS) {
  const table = snapshotByTable.get(spec.schema + "." + spec.table);
  assert.ok(table, "Mapped table must exist in the observed production schema: " + spec.schema + "." + spec.table);
  for (const column of spec.selectColumns) {
    assert.ok(table.columns.includes(column), "Selected column must exist: " + spec.table + "." + column);
  }
  for (const column of spec.orderBy) {
    assert.ok(table.primaryKey.includes(column), "Pagination order must use the table primary key: " + spec.table + "." + column);
  }
  if (spec.filterMode === "owner_eq") {
    assert.ok(table.columns.includes(spec.ownerColumn));
    assert.ok(spec.ownerField);
  } else {
    assert.equal(spec.filterMode, "submission_id_in");
    assert.equal(spec.ownerColumn, null);
    assert.equal(spec.ownerField, null);
    assert.ok(table.columns.includes(spec.relatedSubmissionColumn));
    assert.equal(spec.parentSourceId, "resource_contribution_submission");
  }
}

const owner = "synthetic-owner-a";
const foreign = "synthetic-owner-b";
const usageSpec = getPostgresAccountExportReadSpec("ask_usage");
assert.equal(usageSpec.schema, "private");
assert.equal(usageSpec.accessMode, "single_snapshot_rpc_service_only");
assert.equal(usageSpec.rpcName, "account_export_snapshot_v1");
const previewHandlerSource = readText("supabase/functions/_shared/account-export-preview-handler.mjs");
assert.ok(previewHandlerSource.includes('adminClient.rpc("account_export_snapshot_v1"'),
  "The preview must obtain every server source from the single snapshot RPC.");
assert.equal(previewHandlerSource.includes("account_export_ask_usage_page_v1"), false,
  "The preview must not split Ask usage into a second database snapshot.");
assert.deepEqual(usageSpec.selectColumns, ["user_id", "usage_date", "prompts_used", "updated_at"]);
assert.deepEqual(usageSpec.orderBy, ["user_id", "usage_date"]);
assert.deepEqual(usageSpec.identityColumns, ["user_id", "usage_date"]);
assert.equal(usageSpec.identityField, "id");
const askUsageProjection = projectPostgresAccountExportRows({
  sourceId: "ask_usage",
  ownerSubject: owner,
  rows: [{
    user_id: owner, usage_date: "2026-12-14", prompts_used: 5,
    updated_at: "2026-12-14T12:00:00Z",
  }],
});
assert.deepEqual(askUsageProjection, [{
  userId: owner, day: "2026-12-14", count: 5,
  updatedAt: "2026-12-14T12:00:00Z", id: owner + ":2026-12-14",
}]);

const profileSpec = getPostgresAccountExportReadSpec("profile");
assert.equal(profileSpec.table, "profiles");
assert.equal(profileSpec.ownerColumn, "id");
assert.equal(profileSpec.ownerField, "userId");
const profile = projectPostgresAccountExportRows({
  sourceId: "profile", ownerSubject: owner,
  rows: [{ id: owner, display_name: "Learner A", created_at: "2026-12-14T00:00:00Z", password_hash: "DO_NOT_EXPORT" }],
});
assert.deepEqual(profile, [{ userId: owner, displayName: "Learner A", createdAt: "2026-12-14T00:00:00Z" }]);
assert.throws(() => projectPostgresAccountExportRows({
  sourceId: "profile", ownerSubject: owner, rows: [{ id: foreign, display_name: "Foreign learner" }],
}), /owner_scope_violation/);

const entitlements = projectPostgresAccountExportRows({
  sourceId: "entitlements", ownerSubject: owner,
  rows: [{ user_id: owner, plan_key: "pro", status: "active", source: "admin_grant", note: "ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL", created_by: "synthetic-admin-user" }],
});
assert.equal(entitlements[0].userId, owner);
assert.equal(entitlements[0].plan, "pro");
assert.equal(Object.hasOwn(entitlements[0], "createdBy"), false);
assert.equal(Object.hasOwn(entitlements[0], "note"), false, "Internal entitlement notes are not part of the user-facing export.");
assert.equal(JSON.stringify(entitlements).includes("ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL"), false);

const provider = projectPostgresAccountExportRows({
  sourceId: "provider_directory_submission", ownerSubject: owner,
  rows: [{ id: "provider-a", owner_id: owner, display_name: "Provider A", biography: "Own biography", reviewed_by: "synthetic-reviewer" }],
});
assert.equal(provider[0].ownerId, owner);
assert.equal(provider[0].biography, "Own biography");
assert.equal(Object.hasOwn(provider[0], "reviewedBy"), false);

const contributions = projectPostgresAccountExportRows({
  sourceId: "resource_contribution_submission", collection: "submissions", ownerSubject: owner,
  rows: [{ id: "submission-a", contributor_id: owner, name: "My resources", records: [{ title: "Owned record" }], reviewed_by: "synthetic-reviewer" }],
});
assert.equal(contributions[0].contributorId, owner);
assert.equal(Object.hasOwn(contributions[0], "reviewedBy"), false);
const ownedSubmissionIds = contributions.map(row => row.id);

const items = projectPostgresAccountExportRows({
  sourceId: "resource_contribution_submission", collection: "items",
  ownerSubject: owner, relatedSubmissionIds: ownedSubmissionIds,
  rows: [{
    submission_id: "submission-a", resource_id: "resource-a", category_id: "category-a",
    created_resource: true, created_category_link: true, created_at: "2026-12-14T00:00:00Z",
  }],
});
assert.equal(items.length, 1);
assert.equal(items[0].submissionId, "submission-a");
assert.equal(items[0].itemId, "submission-a:resource-a:category-a");
assert.throws(() => projectPostgresAccountExportRows({
  sourceId: "resource_contribution_submission", collection: "items",
  ownerSubject: owner, relatedSubmissionIds: ownedSubmissionIds,
  rows: [{ submission_id: "submission-b", resource_id: "resource-b", category_id: "category-b" }],
}), /submission_scope_violation/);
assert.throws(() => projectPostgresAccountExportRows({
  sourceId: "resource_contribution_submission", collection: "audit",
  ownerSubject: owner, rows: [],
}), /submission_scope_required/);

const audit = projectPostgresAccountExportRows({
  sourceId: "resource_contribution_submission", collection: "audit",
  ownerSubject: owner, relatedSubmissionIds: ownedSubmissionIds,
  rows: [{
    id: "audit-a", submission_id: "submission-a", actor_id: "synthetic-reviewer",
    action: "submitted", note: "Reviewer private note", affected_count: 1,
    created_at: "2026-12-14T00:00:00Z",
  }],
});
assert.equal(audit[0].submissionId, "submission-a");
assert.equal(audit[0].action, "submitted");
assert.equal(Object.hasOwn(audit[0], "actorId"), false);
assert.equal(Object.hasOwn(audit[0], "note"), false);

const serialized = JSON.stringify({ entitlements, provider, contributions, items, audit });
for (const secret of ["synthetic-admin-user", "synthetic-reviewer", "Reviewer private note", "ADMIN_PRIVATE_ENTITLEMENT_NOTE_SENTINEL"]) {
  assert.equal(serialized.includes(secret), false, "Third-party identity and review note must not be exported.");
}

const childItems = getPostgresAccountExportReadSpec("resource_contribution_submission", "items");
const childAudit = getPostgresAccountExportReadSpec("resource_contribution_submission", "audit");
assert.equal(childItems.filterMode, "submission_id_in");
assert.deepEqual(childItems.orderBy, ["submission_id", "resource_id", "category_id"]);
assert.equal(childAudit.filterMode, "submission_id_in");
assert.ok(childItems.selectColumns.includes("submission_id"));
assert.ok(!childItems.selectColumns.includes("contributor_id"));
assert.ok(!childAudit.selectColumns.includes("actor_id"));
assert.ok(!childAudit.selectColumns.includes("note"));

console.log("Account-export Postgres source map passed: schema snapshot alignment, owner-column mappings, stable primary-key order, parent-scoped contribution children, allowlist projection and third-party identity exclusion.");
