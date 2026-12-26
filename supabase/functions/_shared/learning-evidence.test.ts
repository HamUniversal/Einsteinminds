import {
  getLatestLearningRecordConsent,
  hasTrustedLearningRecordConsent,
  hasTrustedLearningRecordEligibility,
  LEARNING_RECORD_CONSENT_POLICY_VERSION,
  LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION,
  LEARNING_RECORD_PURPOSE,
} from "./learning-evidence.js";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const ELIGIBILITY_REF = "20000000-0000-4000-8000-000000000002";
const CREATED_AT = "2026-12-25T00:00:00.000Z";
const NOTICE_HASH = "a".repeat(64);

function eligibleUser(overrides = {}) {
  return {
    id: USER_ID,
    app_metadata: {
      account_type: "learner_minimum_age",
      learning_record_eligibility_verified: true,
      learning_record_eligibility_policy_version: LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION,
      learning_record_eligibility_verified_at: CREATED_AT,
      learning_record_eligibility_reference: ELIGIBILITY_REF,
      ...overrides,
    },
    user_metadata: {},
  };
}

function grantedConsent(overrides = {}) {
  return {
    id: "30000000-0000-4000-8000-000000000003",
    user_id: USER_ID,
    actor_user_id: USER_ID,
    actor_type: "self",
    decision: "granted",
    purpose: LEARNING_RECORD_PURPOSE,
    consent_policy_version: LEARNING_RECORD_CONSENT_POLICY_VERSION,
    notice_sha256: NOTICE_HASH,
    eligibility_policy_version: LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION,
    eligibility_reference_id: ELIGIBILITY_REF,
    schema_version: 1,
    created_at: CREATED_AT,
    ...overrides,
  };
}

Deno.test("trusted server eligibility requires a fresh allowlisted account type and a complete eligibility reference", () => {
  if (!hasTrustedLearningRecordEligibility(eligibleUser())) {
    throw new Error("Complete server-written eligibility should be accepted.");
  }
  for (const appMetadata of [
    { ...eligibleUser().app_metadata, account_type: "unknown" },
    { ...eligibleUser().app_metadata, learning_record_eligibility_verified: false },
    { ...eligibleUser().app_metadata, learning_record_eligibility_policy_version: "old-policy" },
    { ...eligibleUser().app_metadata, learning_record_eligibility_verified_at: "not-a-date" },
    { ...eligibleUser().app_metadata, learning_record_eligibility_reference: "not-a-uuid" },
    { ...eligibleUser().app_metadata, account_type: "parent_managed_child" },
  ]) {
    if (hasTrustedLearningRecordEligibility({ id: USER_ID, app_metadata: appMetadata, user_metadata: {} })) {
      throw new Error("Malformed, untrusted or supervised-child eligibility must fail closed.");
    }
  }
});

Deno.test("client-supplied user metadata cannot manufacture server-verified eligibility", () => {
  const user = {
    id: USER_ID,
    app_metadata: {},
    user_metadata: {
      account_type: "learner_minimum_age",
      learning_record_eligibility_verified: true,
      learning_record_eligibility_policy_version: LEARNING_RECORD_ELIGIBILITY_POLICY_VERSION,
      learning_record_eligibility_verified_at: CREATED_AT,
      learning_record_eligibility_reference: ELIGIBILITY_REF,
    },
  };
  if (hasTrustedLearningRecordEligibility(user)) {
    throw new Error("User-controlled metadata must never satisfy trusted eligibility.");
  }
});

Deno.test("parent-managed child signals deny self-consent eligibility even with an otherwise valid server decision", () => {
  const childUser = eligibleUser();
  childUser.user_metadata.age_band = "parent_managed";
  if (hasTrustedLearningRecordEligibility(childUser)) {
    throw new Error("A parent-managed child must not self-consent through the adult/learner path.");
  }
});

Deno.test("a consent grant is valid only for the exact eligible owner, purpose, policy and notice", () => {
  const user = eligibleUser();
  if (!hasTrustedLearningRecordConsent(user, grantedConsent())) {
    throw new Error("A matching owner-controlled consent grant should be accepted.");
  }
  const invalidEvents = [
    grantedConsent({ user_id: "40000000-0000-4000-8000-000000000004" }),
    grantedConsent({ actor_user_id: "40000000-0000-4000-8000-000000000004" }),
    grantedConsent({ actor_type: "guardian" }),
    grantedConsent({ decision: "withdrawn" }),
    grantedConsent({ purpose: "another-purpose" }),
    grantedConsent({ consent_policy_version: "old-policy" }),
    grantedConsent({ notice_sha256: "invalid" }),
    grantedConsent({ eligibility_policy_version: "old-policy" }),
    grantedConsent({ eligibility_reference_id: "40000000-0000-4000-8000-000000000004" }),
    grantedConsent({ schema_version: 2 }),
  ];
  for (const event of invalidEvents) {
    if (hasTrustedLearningRecordConsent(user, event)) {
      throw new Error("A mismatched consent event must fail closed.");
    }
  }
});

Deno.test("consent is disabled when the server-side withdrawal block is set", () => {
  const user = eligibleUser({ learning_record_consent_blocked: true });
  if (hasTrustedLearningRecordConsent(user, grantedConsent())) {
    throw new Error("A withdrawal safety block must override an otherwise valid grant.");
  }
});

Deno.test("latest consent lookup uses the user's event-sequence ordering and returns disabled without a grant", async () => {
  let selectedTable = "";
  let orderArgs = null;
  let filter = null;
  const db = {
    from(table) {
      selectedTable = table;
      return {
        select(columns) {
          if (!columns.includes("event_sequence")) throw new Error("Event sequence must be selected.");
          return this;
        },
        eq(column, value) {
          filter = { column, value };
          return this;
        },
        order(column, options) {
          orderArgs = { column, options };
          return this;
        },
        limit(value) {
          if (value !== 1) throw new Error("Only the newest consent event may be read.");
          return this;
        },
        async maybeSingle() { return { data: null, error: null }; },
      };
    },
  };
  const result = await getLatestLearningRecordConsent(db, eligibleUser());
  if (selectedTable !== "learning_record_consent_events"
      || filter?.column !== "user_id" || filter.value !== USER_ID
      || orderArgs?.column !== "event_sequence" || orderArgs.options?.ascending !== false
      || result.enabled !== false || result.event !== null || result.error !== null) {
    throw new Error("Latest-consent lookup must be owner-filtered, newest-first and disabled without an event.");
  }
});

Deno.test("latest consent lookup fails closed when the event ledger is unavailable", async () => {
  const ledgerError = { code: "TEST_LEDGER_UNAVAILABLE" };
  const db = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() { return { data: null, error: ledgerError }; },
      };
    },
  };
  const result = await getLatestLearningRecordConsent(db, eligibleUser());
  if (result.enabled !== false || result.error !== ledgerError) {
    throw new Error("An unavailable consent ledger must never be interpreted as consent.");
  }
});

console.log("PASS: trusted learner eligibility, self-consent integrity, child self-consent denial, withdrawal blocks and latest-ledger failure behavior.");
