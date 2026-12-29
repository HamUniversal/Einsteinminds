import { createClient } from "npm:@supabase/supabase-js@2";
import { createAccountClosureOutboxWorkerHandler } from "./_shared/account-closure-outbox-worker.mjs";

Deno.serve(createAccountClosureOutboxWorkerHandler({
  env: (name: string) => Deno.env.get(name),
  createAdminClient: (url: string, key: string) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  invokeAwsBridge: async (input: {
    accessToken: string;
    body: Record<string, unknown>;
  }) => {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ||
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
    if (!url || !apiKey) throw new Error("aws_bridge_not_configured");
    const endpoint = url.replace(/\\/$/, "") +
      "/functions/v1/account-closure-aws-bridge-staging";
    const result = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + input.accessToken,
        "apikey": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input.body),
    });
    let body: unknown;
    try {
      body = await result.json();
    } catch {
      body = null;
    }
    return { status: result.status, body };
  },
}));
