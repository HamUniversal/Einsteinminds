const JURISDICTION_RE = /^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/;
const AGE_STATUSES = new Set(["LEGAL_ADULT", "DIGITAL_YOUTH", "DIGITAL_MINOR"]);
const WIDGET_STATUSES = new Set(["PENDING", "PASS", "IN_CHALLENGE", "FAILED", "PROHIBITED", "EXPIRED"]);

export function normalizeJurisdiction(value) {
  if (typeof value !== "string") return null;
  const candidate = value.trim().toUpperCase();
  return candidate.length <= 6 && JURISDICTION_RE.test(candidate) ? candidate : null;
}

export function normalizeWidgetStatus(value) {
  if (typeof value !== "string") return null;
  const candidate = value.trim().toUpperCase();
  return WIDGET_STATUSES.has(candidate) ? candidate : null;
}

export function normalizeAgeStatus(value) {
  if (typeof value !== "string") return null;
  const candidate = value.trim().toUpperCase();
  return AGE_STATUSES.has(candidate) ? candidate : null;
}

export function trustedWidgetUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    const hosts = new Set(["family.k-id.com", "family.test.k-id.com"]);
    if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function constantTimeHexEqual(left, right) {
  if (!/^[a-f0-9]{64}$/.test(left) || !/^[a-f0-9]{64}$/.test(right)) return false;
  let mismatch = 0;
  for (let i = 0; i < 64; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

export async function verifyWebhookSignature(rawBody, timestamp, signature, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!timestamp || !/^\d{10}$/.test(timestamp) || !signature || !secret) return false;
  const seconds = Number(timestamp);
  if (!Number.isSafeInteger(seconds) || Math.abs(nowSeconds - seconds) > 300) return false;
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + rawBody));
  const expected = Array.from(new Uint8Array(signed)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return constantTimeHexEqual(signature, expected);
}

export function canGrantEligibility(
  accountType,
  ageStatus,
  providerSessionActive,
  supervised,
  guardianFlowStatus = "unknown",
  independentAgeAssuranceVerified = false,
) {
  if (supervised || providerSessionActive !== true) return false;
  if (!AGE_STATUSES.has(ageStatus)) return false;
  if (accountType === "adult_role_minimum_age") {
    return ageStatus === "LEGAL_ADULT" && independentAgeAssuranceVerified === true;
  }
  if (accountType === "learner_minimum_age") {
    // Below the local digital-consent age, only a completed trusted-adult VPC challenge qualifies.
    if (ageStatus === "DIGITAL_MINOR" && guardianFlowStatus !== "approved") return false;
    return true;
  }
  return false;
}

export function classifyWidgetChallenge(type, status) {
  const normalizedType = typeof type === "string" ? type.trim().toUpperCase() : "";
  const normalizedStatus = typeof status === "string" ? status.trim().toUpperCase() : "";
  const known = new Set(["PASS", "FAIL", "PENDING", "IN_PROGRESS", "POLL_TIMEOUT"]);
  if (!known.has(normalizedStatus)) {
    return { ageAssuranceChallengeVerified: false, guardianFlowStatus: "unknown", failed: false, pending: false };
  }
  if (normalizedType === "CHALLENGE_AGE_GATE_AGE_ASSURANCE" ||
      normalizedType === "CHALLENGE_SESSION_UPGRADE_BY_AGE_ASSURANCE") {
    return {
      ageAssuranceChallengeVerified: normalizedStatus === "PASS",
      guardianFlowStatus: "unknown",
      failed: normalizedStatus === "FAIL",
      pending: normalizedStatus === "PENDING" || normalizedStatus === "IN_PROGRESS" || normalizedStatus === "POLL_TIMEOUT",
    };
  }
  if (normalizedType === "CHALLENGE_PARENTAL_CONSENT") {
    return {
      ageAssuranceChallengeVerified: false,
      guardianFlowStatus: normalizedStatus === "PASS" ? "approved"
        : normalizedStatus === "FAIL" ? "denied"
        : (normalizedStatus === "PENDING" || normalizedStatus === "IN_PROGRESS" || normalizedStatus === "POLL_TIMEOUT") ? "awaiting" : "unknown",
      failed: normalizedStatus === "FAIL",
      pending: normalizedStatus === "PENDING" || normalizedStatus === "IN_PROGRESS" || normalizedStatus === "POLL_TIMEOUT",
    };
  }
  return { ageAssuranceChallengeVerified: false, guardianFlowStatus: "unknown", failed: false, pending: false };
}
