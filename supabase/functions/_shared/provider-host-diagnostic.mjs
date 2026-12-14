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
