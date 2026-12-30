import { createClient } from "npm:@supabase/supabase-js@2";
import { createAccountClosureStagingRequestHandler } from "./_shared/account-closure-staging-request-handler.mjs";

const env = (name: string) => {
  const direct = Deno.env.get(name);
  if (direct !== undefined && direct !== "") return direct;
  // Supabase CLI reserves SUPABASE_* names in env files. Alternate names are
  // accepted only in the explicit loopback-only CI mode.
  return Deno.env.get("R42_ALLOW_LOCAL_TEST") === "true" && name.startsWith("SUPABASE_")
    ? Deno.env.get("R42_LOCAL_" + name)
    : direct;
};

Deno.serve(createAccountClosureStagingRequestHandler({
  env,
  createAuthClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  createAdminClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
