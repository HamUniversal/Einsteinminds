const STAGING_APP_URL = "https://einsteinminds.com/r42-staging-app/";
const MAX_REQUEST_URL_CHARS = 8192;
const ALLOWED_CALLBACK_QUERY = new Map([
  ["code", 4096],
  ["state", 2048],
  ["type", 32],
  ["token_hash", 4096],
  ["error", 128],
  ["error_code", 128],
  ["error_description", 1024],
]);

export function buildStagingAuthCallbackRedirect(requestUrl) {
  if (typeof requestUrl !== "string") return { ok: false, status: 400, code: "INVALID_CALLBACK_URL" };
  if (requestUrl.length > MAX_REQUEST_URL_CHARS) return { ok: false, status: 414, code: "CALLBACK_URL_TOO_LARGE" };

  let incoming;
  try {
    incoming = new URL(requestUrl);
  } catch {
    return { ok: false, status: 400, code: "INVALID_CALLBACK_URL" };
  }

  const target = new URL(STAGING_APP_URL);
  for (const [key, maxLength] of ALLOWED_CALLBACK_QUERY) {
    const values = incoming.searchParams.getAll(key);
    if (values.length > 1) return { ok: false, status: 400, code: "DUPLICATE_CALLBACK_PARAMETER" };
    if (values.length === 0) continue;
    const value = values[0];
    if (value.length > maxLength || /[\\u0000-\\u001f\\u007f]/.test(value)) {
      return { ok: false, status: 400, code: "INVALID_CALLBACK_PARAMETER" };
    }
    target.searchParams.set(key, value);
  }

  if (target.toString().length > MAX_REQUEST_URL_CHARS) return { ok: false, status: 414, code: "CALLBACK_REDIRECT_TOO_LARGE" };
  return { ok: true, status: 302, location: target.toString() };
}
