import assert from "node:assert/strict";
import { buildStagingAuthCallbackRedirect } from "../supabase/functions/_shared/r42-auth-callback-redirect.mjs";

const redirected = buildStagingAuthCallbackRedirect(
  "https://project.supabase.co/functions/v1/r42-auth-callback?code=pkce%2Bcode&state=safe-state&type=recovery&redirect_to=https%3A%2F%2Fevil.example&access_token=discard-me"
);
assert.equal(redirected.ok, true);
const target = new URL(redirected.location);
assert.equal(target.origin, "https://einsteinminds.com");
assert.equal(target.pathname, "/r42-staging-app/");
assert.equal(target.searchParams.get("code"), "pkce+code");
assert.equal(target.searchParams.get("state"), "safe-state");
assert.equal(target.searchParams.get("type"), "recovery");
assert.equal(target.searchParams.has("redirect_to"), false);
assert.equal(target.searchParams.has("access_token"), false);

const tokenHash = buildStagingAuthCallbackRedirect("https://project.supabase.co/callback?token_hash=opaque&type=signup");
assert.equal(tokenHash.ok, true);
assert.equal(new URL(tokenHash.location).searchParams.get("token_hash"), "opaque");

assert.equal(buildStagingAuthCallbackRedirect("https://project.supabase.co/callback?code=one&code=two").code, "DUPLICATE_CALLBACK_PARAMETER");
assert.equal(buildStagingAuthCallbackRedirect("https://project.supabase.co/callback?code=" + "x".repeat(5000)).code, "INVALID_CALLBACK_PARAMETER");
assert.equal(buildStagingAuthCallbackRedirect("https://project.supabase.co/callback?code=" + "x".repeat(9000)).status, 414);
assert.equal(buildStagingAuthCallbackRedirect(null).code, "INVALID_CALLBACK_URL");

console.log("PASS: staging Auth callback preserves bounded PKCE/email-verification parameters, rejects duplicates, drops unsafe redirect/token parameters, and never accepts an open redirect.");
