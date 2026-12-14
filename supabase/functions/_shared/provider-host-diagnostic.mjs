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
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}
