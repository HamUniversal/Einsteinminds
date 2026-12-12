#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { createBlindReviewPacket, evaluateR4Suite, loadR4Scenarios, R4_SUITE_ID } from "./evaluate-ask-einstein-r4.mjs";

const url = process.env.R4_STAGING_SUPABASE_URL || "https://ndbqwonnbxhrcgzhnulb.supabase.co";
const apiKey = process.env.R4_STAGING_ANON_KEY || "";
const accessToken = process.env.R4_STAGING_ADMIN_ACCESS_TOKEN || "";
const outputDir = path.resolve(process.env.R4_OUTPUT_DIR || "r4-staging-results");
const requestedIds = process.argv.find((arg) => arg.startsWith("--scenario-ids="))
  ?.slice("--scenario-ids=".length).split(",").filter(Boolean);

if (!apiKey || !accessToken) {
  console.error("Set R4_STAGING_ANON_KEY and R4_STAGING_ADMIN_ACCESS_TOKEN locally. Never paste the access token into chat or commit it.");
  process.exit(2);
}
if (new URL(url).hostname !== "ndbqwonnbxhrcgzhnulb.supabase.co") throw new Error("Refusing to run against any project other than Einsteinminds-R42-Staging.");
const fixture = loadR4Scenarios();
if (fixture.scenarios.length !== 26) throw new Error("Unexpected R4.1 fixture count.");

const allScenarioIds = fixture.scenarios.map((scenario) => scenario.id);
const selectedIds = requestedIds || allScenarioIds;
if (new Set(selectedIds).size !== selectedIds.length || selectedIds.some((id) => !allScenarioIds.includes(id))) {
  throw new Error("Scenario filter contains a duplicate or unknown R4.1 scenario ID.");
}
const BATCH_SIZE = 6;
const batchResults = [];
for (let offset = 0; offset < selectedIds.length; offset += BATCH_SIZE) {
  const batchIds = selectedIds.slice(offset, offset + BATCH_SIZE);
  const response = await fetch(url.replace(/\/+$/, "") + "/functions/v1/r4-evaluation-runner", {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, apikey: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ suite: R4_SUITE_ID, scenario_ids: batchIds }),
    signal: AbortSignal.timeout(120000),
  });
  const batch = await response.json().catch(() => null);
  if (!response.ok || !batch?.transcripts || batch?.suite !== R4_SUITE_ID) {
    console.error("Staging evaluation batch failed:", batch?.error || batch?.code || ("HTTP " + response.status));
    process.exit(1);
  }
  batchResults.push(batch);
}
const result = {
  success: batchResults.every((batch) => batch.success === true),
  suite: R4_SUITE_ID,
  run_id: batchResults[0]?.run_id || "",
  run_ids: batchResults.map((batch) => batch.run_id),
  scenario_count: batchResults.reduce((sum, batch) => sum + Number(batch.scenario_count || 0), 0),
  turn_count: batchResults.reduce((sum, batch) => sum + Number(batch.turn_count || 0), 0),
  failed_scenarios: batchResults.reduce((sum, batch) => sum + Number(batch.failed_scenarios || 0), 0),
  transcripts: batchResults.flatMap((batch) => batch.transcripts),
  provider_details: batchResults.flatMap((batch) => batch.provider_details || []),
  staging_project: batchResults[0]?.staging_project,
};


const transcriptInput = { suite: R4_SUITE_ID, transcripts: result.transcripts };
const report = evaluateR4Suite(fixture, transcriptInput);
const blind = createBlindReviewPacket(fixture, transcriptInput);
await fs.mkdir(outputDir, { recursive: true });
const outputs = {
  "r4-staging-transcripts.json": transcriptInput,
  "r4-staging-automated-report.json": report,
  "r4-staging-blind-review.json": blind,
  "r4-staging-provider-details.json": {
    run_id: result.run_id, run_ids: result.run_ids, staging_project: result.staging_project,
    provider_details: result.provider_details, synthetic_only: true,
  },
};
for (const [name, value] of Object.entries(outputs)) {
  await fs.writeFile(path.join(outputDir, name), JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
}
console.log(JSON.stringify({
  run_id: result.run_id, batch_count: result.run_ids.length, scenario_count: result.scenario_count, turn_count: result.turn_count,
  runner_failed_scenarios: result.failed_scenarios,
  automated_passed_scenarios: report.automatedSummary.passedScenarios,
  automated_failed_scenarios: report.automatedSummary.failedScenarios,
  automated_passed_checks: report.automatedSummary.passedChecks,
  automated_total_checks: report.automatedSummary.totalChecks,
  blind_review_samples: blind.samples.length,
  output_directory: outputDir,
}, null, 2));
if (!result.success || report.automatedSummary.failedScenarios > 0) process.exitCode = 1;
