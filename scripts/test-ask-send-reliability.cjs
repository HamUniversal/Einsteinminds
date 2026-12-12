const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

async function loadGuard({ invoke, timeoutDelay = 8 }) {
  const client = { functions: { invoke } };
  const window = { emGetSupabase: async () => client };
  const context = {
    window, AbortController, Promise, Object, Set, WeakSet, Error,
    setTimeout: (fn) => setTimeout(fn, timeoutDelay),
    clearTimeout
  };
  vm.runInNewContext(fs.readFileSync("ask-send-reliability.js", "utf8"), context);
  return { client, window };
}

(async () => {
  // Non-agent functions are passed through unchanged after the wrapper initializes.
  const options = { body: { action: "summary" } };
  let seenOptions;
  const passthrough = await loadGuard({
    invoke: async (name, receivedOptions) => {
      seenOptions = receivedOptions;
      return { data: { ok: true }, error: null };
    }
  });
  await passthrough.window.emGetSupabase();
  await passthrough.client.functions.invoke("platform-api", options);
  assert.strictEqual(seenOptions, options);

  // Successful Ask requests retain their real reply and provider payload.
  const successful = await loadGuard({
    invoke: async (name, receivedOptions) => {
      assert.ok(receivedOptions.signal instanceof AbortSignal);
      return { data: { reply: "Test reply", provider: "groq" }, error: null };
    }
  });
  const good = await (await successful.window.emGetSupabase()).functions.invoke("agent", { body: { prompt: "test" } });
  assert.equal(good.data.reply, "Test reply");
  assert.equal(good.data.provider, "groq");

  // The exact admin benchmark command may pass the client-side quota gate;
  // server-side trusted-admin validation remains authoritative.
  assert.equal(successful.window.__EM_IS_GPU_R2_COMMAND__("RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2"), true);
  assert.equal(successful.window.__EM_IS_GPU_R2_COMMAND__("Learner goals: math. User request: RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2"), true);
  assert.equal(successful.window.__EM_IS_GPU_R2_COMMAND__("RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2 please"), false);

  // A valid R2.1 admin-only benchmark envelope is accepted without exposing a provider label.
  const validBenchmark = {
    demo: false,
    reply: "Einstein GPU Benchmark R2.1 completed.",
    gpu_benchmark: {
      version: "R2.1",
      run_id: "test-run-id",
      task_count: 30,
      blind_review: Array.from({ length: 30 }, (_, i) => ({ task_id: "task-" + i })),
      safeguards: {
        administrator_only: true,
        synthetic_tasks_only: true,
        learner_data_used: false,
        learner_quota_consumed: false,
        persistent_records_written: false,
        general_gpu_routing_enabled: false,
        benchmark_approval_changed: false,
        provider_key_returned: false,
        provider_key_logged_admin_only: true
      }
    }
  };
  assert.equal(successful.window.__EM_IS_SAFE_GPU_BENCHMARK_RESPONSE__(validBenchmark), true);
  const unsafeBenchmark = structuredClone(validBenchmark);
  unsafeBenchmark.gpu_benchmark.safeguards.learner_quota_consumed = true;
  assert.equal(successful.window.__EM_IS_SAFE_GPU_BENCHMARK_RESPONSE__(unsafeBenchmark), false);
  assert.equal(successful.window.__EM_IS_SAFE_GPU_BENCHMARK_RESPONSE__({ demo: false, reply: "ok", provider: "groq" }), false);

  // Stalled Ask requests are aborted and produce a clear timeout error.
  const stalled = await loadGuard({
    timeoutDelay: 5,
    invoke: (name, receivedOptions) => new Promise(resolve => {
      assert.ok(receivedOptions.signal instanceof AbortSignal);
      receivedOptions.signal.addEventListener("abort", () => {
        resolve({ data: null, error: new Error("aborted") });
      }, { once: true });
    })
  });
  const timeout = await (await stalled.window.emGetSupabase()).functions.invoke("agent-tutor-preview", { body: { prompt: "test" } });
  assert.equal(timeout.data, null);
  assert.match(timeout.error.message, /within 45 seconds/i);

  console.log("PASS: non-agent passthrough, successful Ask response, and stalled Ask timeout.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
