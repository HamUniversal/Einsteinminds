import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import {
  ACCOUNT_CLOSURE_CATEGORY_KEYS_V2,
  createTombstoneEnvelopeV2,
} from "../supabase/functions/_shared/account-tombstone-envelope-v2.mjs";

const opaque = prefix => prefix + "_synth_" + randomBytes(12).toString("hex");
const now = new Date();
const createdAt = now.toISOString();
const retentionUntil = new Date(Math.ceil((now.getTime() + 45 * 24 * 60 * 60 * 1000) / 1000) * 1000).toISOString();

const categoryDispositions = ACCOUNT_CLOSURE_CATEGORY_KEYS_V2.map(category => ({
  category,
  status: "not_applicable",
  evidenceRef: opaque("evd"),
  retentionBasisCode: null,
  retentionUntil: null,
}));

const envelope = await createTombstoneEnvelopeV2({
  tombstoneRef: opaque("tmb"),
  closureRef: opaque("clo"),
  subjectRef: opaque("sub"),
  closureEpoch: 1,
  policyVersion: "1.1.0",
  createdAt,
  retention: {
    verified: true,
    retentionUntil,
    bufferDays: 30,
    inventoryEvidenceRef: opaque("evd"),
    backupSnapshotRefs: [],
  },
  overallStatus: "completed_with_retention",
  allDataErasedClaimAllowed: false,
  categoryDispositions,
});

const event = {
  mode: "synthetic-only",
  operation: "publish_synthetic_tombstone",
  requestId: opaque("req"),
  envelope,
};

const outputPath = process.argv[2];
const serialized = JSON.stringify(event, null, 2);
if (outputPath) await writeFile(outputPath, serialized + "\n", { mode: 0o600 });
else process.stdout.write(serialized + "\n");
