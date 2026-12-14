import { getPrimaryProviderHostname, resolvePrimaryProviderBaseUrl } from "./ai-provider-url.mjs";

/**
 * Return the minimum safe information needed to validate a configured
 * provider destination. Never return the configured URL or its components
 * other than the hostname.
 */
export function buildPrimaryProviderHostDiagnostic(configuredBase) {
  const resolved = resolvePrimaryProviderBaseUrl(configuredBase);
  return {
    provider_host: getPrimaryProviderHostname(configuredBase),
    allowlist_approved: resolved.ok === true,
  };
}

/** Extract a Bearer token without attempting to validate its cryptographic form. */
export function extractBearerToken(authorization) {
  if (typeof authorization !== "string") return "";
  const normalized = authorization.trim();
  const separator = normalized.search(/\s/);
  if (separator <= 0 || normalized.slice(0, separator).toLowerCase() !== "bearer") return "";
  return normalized.slice(separator).trim();
}
