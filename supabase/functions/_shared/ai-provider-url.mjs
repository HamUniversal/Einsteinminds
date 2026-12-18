const DEFAULT_PRIMARY_PROVIDER_BASE_URL = "https://api.groq.com/openai/v1";
const LOCAL_CI_MOCK_URL = /^http:\/\/kong:8000\/functions\/v1\/mock-openai$/i;

/**
 * Resolve the only approved primary inference destination.
 *
 * Production traffic is restricted to Groq's documented OpenAI-compatible
 * endpoint. The sole HTTP exception is the exact internal Supabase mock used
 * by CI, and it is available only when the caller explicitly opts in.
 *
 * @param {unknown} configuredBase
 * @param {boolean} allowLocalMock
 * @returns {{ok:true,base:string,provider:"groq"|"local_mock",reason:""} | {ok:false,base:"",provider:"",reason:string}}
 */
export function resolvePrimaryProviderBaseUrl(configuredBase, allowLocalMock = false) {
  const supplied = typeof configuredBase === "string" ? configuredBase.trim() : "";
  const candidate = (supplied || DEFAULT_PRIMARY_PROVIDER_BASE_URL).replace(/\/+$/, "");

  if (allowLocalMock && LOCAL_CI_MOCK_URL.test(candidate)) {
    return { ok: true, base: candidate, provider: "local_mock", reason: "" };
  }

  // URL.search and URL.hash serialize an empty trailing "?" or "#" as an
  // empty string. Reject the delimiters in the original input as well, so
  // those ambiguous spellings cannot bypass the no-query/no-fragment contract.
  if (candidate.includes("?") || candidate.includes("#")) {
    return { ok: false, base: "", provider: "", reason: "query_or_fragment_not_allowed" };
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, base: "", provider: "", reason: "invalid_url" };
  }

  if (url.protocol !== "https:") {
    return { ok: false, base: "", provider: "", reason: "https_required" };
  }
  const rawAuthority = candidate.match(/^https:\/\/([^/?#]+)/i)?.[1] || "";
  if (url.username || url.password || rawAuthority.includes("@")) {
    return { ok: false, base: "", provider: "", reason: "credentials_not_allowed" };
  }
  // Match the original authority exactly. URL parsing may discard embedded
  // tabs/newlines and normalize unusual port spellings before hostname checks.
  if (!/^api\.groq\.com(?::443)?$/i.test(rawAuthority)
    || url.hostname.toLowerCase() !== "api.groq.com") {
    return { ok: false, base: "", provider: "", reason: "host_not_allowlisted" };
  }
  if (url.port) {
    return { ok: false, base: "", provider: "", reason: "non_default_port_not_allowed" };
  }
  if (url.search || url.hash) {
    return { ok: false, base: "", provider: "", reason: "query_or_fragment_not_allowed" };
  }
  // Compare the raw path before URL parsing normalizes dot segments or
  // backslashes into a different path that happens to look allowlisted.
  const rawPath = rawAuthority ? candidate.slice(candidate.indexOf(rawAuthority) + rawAuthority.length) : "";
  if (rawPath.replace(/\/+$/, "") !== "/openai/v1") {
    return { ok: false, base: "", provider: "", reason: "path_not_allowlisted" };
  }
  if (url.pathname !== "/openai/v1") {
    return { ok: false, base: "", provider: "", reason: "path_not_allowlisted" };
  }

  return {
    ok: true,
    base: url.origin + url.pathname,
    provider: "groq",
    reason: "",
  };
}

/**
 * Return only the configured provider hostname for a trusted administrator
 * diagnostic. Never return URL credentials, path, query, fragment or port.
 *
 * @param {unknown} configuredBase
 * @returns {string}
 */
export function getPrimaryProviderHostname(configuredBase) {
  const supplied = typeof configuredBase === "string" ? configuredBase.trim() : "";
  const candidate = supplied || DEFAULT_PRIMARY_PROVIDER_BASE_URL;
  try {
    return new URL(candidate).hostname.toLowerCase();
  } catch {
    return "";
  }
}
