import { createClient } from "npm:@supabase/supabase-js@2";
import { createAccountClosureStagingRequestHandler } from "../_shared/account-closure-staging-request-handler.mjs";

Deno.serve(createAccountClosureStagingRequestHandler({
  env: (name: string) => Deno.env.get(name),
  createAuthClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  createAdminClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
