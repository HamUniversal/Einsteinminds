import { createClient } from "npm:@supabase/supabase-js@2";
import { createAccountClosureOutboxWorkerHandler } from "./_shared/account-closure-outbox-worker.mjs";

Deno.serve(createAccountClosureOutboxWorkerHandler({
  env: (name: string) => Deno.env.get(name),
  createAdminClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
