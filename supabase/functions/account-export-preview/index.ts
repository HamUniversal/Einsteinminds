import { createClient } from "npm:@supabase/supabase-js@2";
import { createAccountExportPreviewHandler } from "../_shared/account-export-preview-handler.mjs";

Deno.serve(createAccountExportPreviewHandler({
  env: (name: string) => Deno.env.get(name),
  createAuthClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  createAdminClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
}));
