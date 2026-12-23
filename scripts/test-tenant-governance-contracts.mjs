import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
const readText = relative => fs.readFileSync(path.join(root, relative), "utf8");
const registrySchema = readJson("schemas/tenant-registry-entry-v1.schema.json");
const grantSchema = readJson("schemas/tenant-role-grant-v1.schema.json");
const relationshipSchema = readJson("schemas/learner-relationship-v1.schema.json");
const flowSchema = readJson("schemas/learning-data-flow-register-v1.schema.json");
const register = readJson("governance/learning-data-flow-register-v1.json");

function schemaEnvelope(schema, required) {
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.type, "object");
  assert.equal(schema.additionalProperties, false);
  for (const field of required) assert.ok(schema.required.includes(field), "Missing required schema field: " + field);
}
schemaEnvelope(registrySchema, ["tenantRef","tenantType","status","parentTenantRefs","verification"]);
schemaEnvelope(grantSchema, ["principalRef","tenantRef","roleKey","scope","capabilities","status","issuerRef","verification","expiresAt"]);
schemaEnvelope(relationshipSchema, ["principalRef","learnerRef","relationshipType","status","verification","expiresAt"]);
schemaEnvelope(flowSchema, ["registryVersion","asOf","inventoryStatus","flows"]);

assert.ok(grantSchema.properties.scope.properties.includeDescendants.const===false);
assert.equal(grantSchema.properties.roleKey.enum.includes("platform_operator"),false,"Platform operators are not tenant roles.");
assert.ok(grantSchema.properties.verification.allOf?.[0]?.then?.properties?.verifiedAt?.type==="string");
assert.ok(registrySchema.properties.verification.allOf?.[0]?.then?.properties?.verifiedByRef);
assert.ok(relationshipSchema.properties.verification.allOf?.[0]?.then?.properties?.verificationRef);
assert.equal(flowSchema.$defs.flow.allOf.length,2,"Flow schema must enforce current-flow and approved-retention gates.");

const opaque = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(value);
const allowedRoles = new Set(["learner","educator","tenant_admin","integration_admin","records_steward"]);
const allowedCapabilities = new Set(grantSchema.properties.capabilities.items.enum);
const roleCapabilities = {
  learner:new Set(["learner.profile.read.self","learning.workspace.read.self","learning.workspace.write.self","learning.evidence.read.self","learning.evidence.export.self","learning.evidence.delete.request.self","learning.consent.manage.self"]),
  educator:new Set(["class.roster.read.assigned","class.assignment.manage.assigned","learning.activity.assign.assigned","learning.work.review.assigned","learning.evidence.read.assigned"]),
  tenant_admin:new Set(["tenant.membership.read","tenant.membership.manage","tenant.policy.read","tenant.integration.read","tenant.integration.manage","tenant.audit.read.metadata"]),
  integration_admin:new Set(["tenant.integration.read","tenant.integration.manage"]),
  records_steward:new Set(["learning.record.export.approve","learning.record.disclosure.review","learning.record.correction.process","learning.record.deletion.process"])
};
function validateGrant(grant) {
  assert.equal(grant.schemaVersion,"1.0.0");
  assert.ok(/^[0-9a-f-]{36}$/i.test(grant.grantId));
  assert.ok(opaque(grant.principalRef) && opaque(grant.tenantRef) && opaque(grant.issuerRef));
  assert.ok(allowedRoles.has(grant.roleKey));
  assert.equal(grant.scope.includeDescendants,false);
  assert.ok(grant.scope.resourceRefs.length > 0 && grant.scope.resourceRefs.every(opaque));
  assert.ok(grant.capabilities.length > 0 && new Set(grant.capabilities).size === grant.capabilities.length);
  for (const capability of grant.capabilities) {
    assert.ok(allowedCapabilities.has(capability),"Unknown capability: "+capability);
    assert.ok(roleCapabilities[grant.roleKey].has(capability),"Role "+grant.roleKey+" may not hold "+capability);
  }
  assert.ok(["pending_verification","active","suspended","revoked","expired"].includes(grant.status));
  if (grant.status === "active") {
    assert.equal(grant.verification.status,"verified");
    assert.ok(typeof grant.verification.method === "string" && opaque(grant.verification.verificationRef) && opaque(grant.verification.verifiedByRef));
    assert.ok(Number.isFinite(Date.parse(grant.verification.verifiedAt)));
  }
  if (grant.status === "revoked") assert.ok(grant.revokedAt);
  assert.ok(Date.parse(grant.issuedAt) <= Date.parse(grant.validFrom));
  assert.ok(Date.parse(grant.validFrom) < Date.parse(grant.expiresAt),"Every role grant must expire.");
}

function validateTenantEntry(tenant) {
  assert.equal(tenant.schemaVersion,"1.0.0");
  assert.ok(opaque(tenant.tenantRef));
  assert.ok(registrySchema.properties.tenantType.enum.includes(tenant.tenantType));
  assert.ok(["pending_verification","active","suspended","closed"].includes(tenant.status));
  assert.ok(tenant.parentTenantRefs.every(opaque));
  assert.ok(!tenant.parentTenantRefs.includes(tenant.tenantRef));
  if (tenant.status==="active") {
    assert.equal(tenant.verification.status,"verified");
    assert.ok(typeof tenant.verification.method==="string" && opaque(tenant.verification.verificationRef) && opaque(tenant.verification.verifiedByRef));
    assert.ok(Number.isFinite(Date.parse(tenant.verification.verifiedAt)));
  }
}

const grantFixture={
  schemaVersion:"1.0.0",grantId:"11111111-1111-4111-8111-111111111111",principalRef:"principal:learner-1",tenantRef:"tenant:school-1",
  roleKey:"educator",scope:{scopeType:"class",resourceRefs:["class:grade-5-a"],includeDescendants:false},
  capabilities:["class.roster.read.assigned","learning.work.review.assigned","learning.evidence.read.assigned"],
  status:"active",issuerRef:"issuer:tenant-provisioner",
  verification:{status:"verified",method:"signed_roster",verificationRef:"verification:roster-1",verifiedByRef:"issuer:district-idp",verifiedAt:"2026-12-13T00:00:00.000Z"},
  policyVersion:"1.0.0",idempotencyKey:"22222222-2222-4222-8222-222222222222",
  issuedAt:"2026-12-13T00:00:00.000Z",validFrom:"2026-12-13T00:00:00.000Z",expiresAt:"2027-01-13T00:00:00.000Z",revokedAt:null
};
validateGrant(grantFixture);
assert.throws(()=>validateGrant({...grantFixture,roleKey:"tenant_admin",capabilities:["learning.evidence.read.assigned"]}),/may not hold/);
assert.throws(()=>validateGrant({...grantFixture,scope:{...grantFixture.scope,includeDescendants:true}}),/false/);
assert.throws(()=>validateGrant({...grantFixture,expiresAt:grantFixture.validFrom}),/must expire/);
assert.throws(()=>validateGrant({...grantFixture,verification:{...grantFixture.verification,status:"pending"}}),/verified/);
assert.throws(()=>validateGrant({...grantFixture,capabilities:["*"]}),/Unknown capability/);

const tenantFixture={
  tenantRef:"tenant:school-1",tenantType:"school",displayName:"Synthetic School",
  status:"active",parentTenantRefs:["tenant:district-1"],jurisdiction:"US-CA",
  verification:{status:"verified",method:"institutional_idp",verificationRef:"verification:school-1",verifiedByRef:"issuer:trusted-idp",verifiedAt:"2026-12-13T00:00:00.000Z"},
  schemaVersion:"1.0.0",policyVersion:"1.0.0",createdAt:"2026-12-13T00:00:00.000Z",updatedAt:"2026-12-13T00:00:00.000Z"
};
validateTenantEntry({...tenantFixture,schemaVersion:"1.0.0"});
assert.equal(tenantFixture.status,"active");
assert.ok(tenantFixture.parentTenantRefs.every(opaque));
assert.ok(!tenantFixture.parentTenantRefs.includes(tenantFixture.tenantRef),"A tenant cannot be its own parent.");
const tenantGraph=new Map([["tenant:district-1",[]],["tenant:school-1",["tenant:district-1"]]]);
function checkAcyclic(graph) {
  const active=new Set(),done=new Set();
  function visit(id) {
    if(active.has(id)) throw new Error("tenant hierarchy cycle");
    if(done.has(id)) return;
    active.add(id);
    for(const parent of graph.get(id)||[]) {
      assert.ok(graph.has(parent),"unknown parent tenant");
      visit(parent);
    }
    active.delete(id);done.add(id);
  }
  for(const id of graph.keys()) visit(id);
}
checkAcyclic(tenantGraph);
assert.throws(()=>checkAcyclic(new Map([["tenant:a",["tenant:b"]],["tenant:b",["tenant:a"]]])),/cycle/);

const relationshipFixture={
  schemaVersion:"1.0.0",relationshipId:"33333333-3333-4333-8333-333333333333",
  principalRef:"principal:guardian-1",learnerRef:"learner:child-1",tenantRef:null,
  relationshipType:"guardian_of",status:"verified",jurisdiction:"US-CA",
  verification:{status:"verified",method:"trusted_verification_provider",verificationRef:"verification:guardian-1",verifiedByRef:"issuer:relationship-service",verifiedAt:"2026-12-13T00:00:00.000Z"},
  policyVersion:"1.0.0",validFrom:"2026-12-13T00:00:00.000Z",expiresAt:"2027-01-13T00:00:00.000Z",revokedAt:null
};
assert.equal(relationshipFixture.status,"verified");
assert.equal(relationshipFixture.verification.status,"verified");
assert.ok(typeof relationshipFixture.verification.method==="string" && opaque(relationshipFixture.verification.verificationRef) && opaque(relationshipFixture.verification.verifiedByRef));
assert.ok(Number.isFinite(Date.parse(relationshipFixture.verification.verifiedAt)));
assert.ok(Date.parse(relationshipFixture.validFrom)<Date.parse(relationshipFixture.expiresAt));
assert.ok(!("capabilities" in relationshipFixture) && !("consent" in relationshipFixture),"A relationship edge cannot confer data permissions or consent.");
assert.ok(relationshipFixture.principalRef!==relationshipFixture.learnerRef);

assert.equal(register.schemaVersion,"1.0.0");
assert.equal(register.registryVersion,"1.3.0");
assert.equal(register.inventoryStatus,"partial");
assert.ok(register.flows.length>=10);
const states=new Set(["production_current","staging_only","source_only","not_implemented"]);
const ids=new Set();
const flowContract=flowSchema.$defs.flow;
const flowRequired=flowContract.required;
for(const item of register.flows) {
  for(const key of flowRequired) assert.ok(Object.prototype.hasOwnProperty.call(item,key),"Flow is missing required field: "+key);
  assert.ok(!ids.has(item.flowId),"Duplicate data-flow ID: "+item.flowId); ids.add(item.flowId);
  assert.ok(states.has(item.state));
  assert.ok(flowContract.properties.dataCategory.enum.includes(item.dataCategory));
  assert.ok(item.dataSubjects.length>0 && item.dataClasses.length>0);
  assert.ok(flowContract.properties.tenantBoundary.enum.includes(item.tenantBoundary));
  assert.ok(flowContract.properties.thirdPartyProcessing.enum.includes(item.thirdPartyProcessing));
  assert.ok(item.retention && ["not_verified","not_approved","future_design","not_applicable","approved"].includes(item.retention.status));
  if(item.state==="production_current" || item.state==="staging_only") {
    assert.ok(["not_verified","not_approved"].includes(item.retention.status),"Current flows cannot claim an approved schedule without evidence.");
  }
  if(item.retention.status!=="approved") {
    assert.equal(item.retention.policyRef,null);
    assert.equal(item.retention.duration,null);
    assert.equal(item.retention.trigger,null);
  } else {
    assert.ok(item.retention.policyRef && item.retention.duration && item.retention.trigger);
  }
  const deletionKeys=["primaryStore","derivedData","objectStorage","caches","exports","operationalLogs","backups","processors"];
  for(const key of deletionKeys) assert.ok(["verified","not_verified","not_assessed","not_applicable"].includes(item.deletionCoverage[key]));
}
const byFlow=new Map(register.flows.map(x=>[x.flowId,x]));
assert.equal(byFlow.get("r42-staging-learning-evidence").state,"staging_only");
assert.ok(byFlow.get("r42-staging-learning-evidence").knownGaps.some(x=>x.includes("no tenant reference")));
assert.ok(byFlow.get("r42-staging-consent-eligibility").state==="staging_only");
const tenantAuthorityFlow=byFlow.get("r42-staging-tenant-authority");
assert.ok(tenantAuthorityFlow,"The staging tenant-authority data flow must be registered.");
assert.equal(tenantAuthorityFlow.state,"staging_only");
assert.equal(tenantAuthorityFlow.dataCategory,"institutional_authority");
assert.equal(tenantAuthorityFlow.tenantBoundary,"staging_system_scoped");
assert.equal(tenantAuthorityFlow.retention.status,"not_approved");
assert.ok(tenantAuthorityFlow.knownGaps.some(x=>x.includes("not yet wired")));
assert.equal(byFlow.get("institutional-interoperability-adapters").state,"not_implemented");
assert.equal(byFlow.get("source-only-domain-packs-and-contracts").state,"source_only");
assert.ok(byFlow.get("tutor-request-provider-processing").knownGaps.some(x=>x.includes("retention")));
assert.ok(byFlow.get("workspace-export-and-backup").knownGaps.some(x=>x.includes("complete data export")));

const tenancyDoc=readText("docs/TENANCY_AUTHORITY_AND_LEARNER_RELATIONSHIPS_V1.md");
const retentionDoc=readText("docs/LEARNING_DATA_FLOW_RETENTION_REGISTER_V1.md");
const mappingDoc=readText("docs/R42_TO_UNIVERSAL_EVIDENCE_MAPPING_V1.md");
assert.ok(tenancyDoc.includes("Parent/child tenant links") && tenancyDoc.includes("never automatically inherits"));
assert.ok(tenancyDoc.includes("A relationship record contains **no capability list and no consent flag**"));
assert.ok(tenancyDoc.includes("parent-managed child records stay disabled"));
assert.ok(retentionDoc.includes("No retention duration has been invented in v1."));
assert.ok(retentionDoc.includes("EM_R42_LEARNING_RECORDS_ENABLED = false"));
assert.ok(mappingDoc.includes("R42 staging gap addressed"));
assert.ok(mappingDoc.includes("tutor_model_assessment"));
assert.ok(mappingDoc.includes("not implemented"));
const htaccess=readText(".htaccess");
assert.ok(htaccess.includes("governance"),"The machine-readable data-flow register directory must be blocked from public web access.");
const releaseValidator=readText("scripts/validate-release.mjs");
for(const file of [
  "schemas/tenant-registry-entry-v1.schema.json",
  "schemas/tenant-role-grant-v1.schema.json",
  "schemas/learner-relationship-v1.schema.json",
  "schemas/learning-data-flow-register-v1.schema.json",
  "governance/learning-data-flow-register-v1.json",
  "docs/TENANCY_AUTHORITY_AND_LEARNER_RELATIONSHIPS_V1.md",
  "docs/LEARNING_DATA_FLOW_RETENTION_REGISTER_V1.md",
  "docs/R42_TO_UNIVERSAL_EVIDENCE_MAPPING_V1.md",
  "scripts/test-tenant-governance-contracts.mjs"
]) assert.ok(releaseValidator.includes(file),"Release validator must require "+file);

console.log("Tenant and data-governance contracts: tenant authority, scoped role grants, separate learner relationships, acyclic tenant hierarchy, honest data-flow states, unapproved retention holds and R42 evidence-mapping blockers passed.");
