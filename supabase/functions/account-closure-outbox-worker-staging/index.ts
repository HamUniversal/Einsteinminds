import { createClient } from "npm:@supabase/supabase-js@2";
import { createAccountClosureOutboxWorkerHandler } from "./_shared/account-closure-outbox-worker.mjs";

const env = (name: string) => {
  const localTest = Deno.env.get("R42_ALLOW_LOCAL_TEST") === "true";
  // Supabase CLI may inject an internal SUPABASE_URL before loading the env file.
  // In the explicitly enabled local test mode, the loopback-only values must win.
  if (localTest && name.startsWith("SUPABASE_")) {
    const localValue = Deno.env.get("R42_LOCAL_" + name);
    if (localValue !== undefined && localValue !== "") return localValue;
  }
  return Deno.env.get(name);
};

Deno.serve(createAccountClosureOutboxWorkerHandler({
  env,
  createAdminClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
