/* Einstein Minds — Ask request reliability guard.
   Bounds requests to the existing authenticated Ask Edge Functions only.
   Does not change provider selection, quota handling, or other app workflows. */
(function () {
  "use strict";

  const originalGetSupabase = window.emGetSupabase;
  if (typeof originalGetSupabase !== "function" || window.__EM_ASK_SEND_TIMEOUT_GUARD__) return;

  const agentFunctions = new Set(["agent", "agent-tutor-preview"]);
  const wrappedClients = new WeakSet();
  const requestTimeoutMs = 45000;

  // R2.1 intentionally omits a single-provider label so blind A/B identities
  // stay hidden. Accept only the exact server-attested, administrator-only,
  // synthetic, non-quota, non-persistent benchmark envelope.
  window.__EM_IS_GPU_R2_COMMAND__ = function (value) {
    const normalized = String(value || "").trim().toUpperCase();
    const command = "RUN EINSTEIN GPU COMPARATIVE BENCHMARK R2";
    if (normalized === command) return true;
    const marker = "USER REQUEST:";
    const markerIndex = normalized.lastIndexOf(marker);
    return markerIndex >= 0 && normalized.slice(markerIndex + marker.length).trim() === command;
  };

  window.__EM_IS_SAFE_GPU_BENCHMARK_RESPONSE__ = function (data) {
    const benchmark = data && data.gpu_benchmark;
    const safeguards = benchmark && benchmark.safeguards;
    return Boolean(
      benchmark &&
      benchmark.version === "R2.1" &&
      typeof benchmark.run_id === "string" &&
      benchmark.run_id.length > 0 &&
      benchmark.task_count === 30 &&
      Array.isArray(benchmark.blind_review) &&
      benchmark.blind_review.length === 30 &&
      safeguards &&
      safeguards.administrator_only === true &&
      safeguards.synthetic_tasks_only === true &&
      safeguards.learner_data_used === false &&
      safeguards.learner_quota_consumed === false &&
      safeguards.persistent_records_written === false &&
      safeguards.general_gpu_routing_enabled === false &&
      safeguards.benchmark_approval_changed === false &&
      safeguards.provider_key_returned === false &&
      safeguards.provider_key_logged_admin_only === true &&
      data.demo === false &&
      typeof data.reply === "string" &&
      data.reply.length > 0
    );
  };

  window.emGetSupabase = async function () {
    const client = await originalGetSupabase.apply(this, arguments);
    const functions = client && client.functions;
    if (!functions || typeof functions.invoke !== "function" || wrappedClients.has(functions)) {
      return client;
    }

    const originalInvoke = functions.invoke.bind(functions);
    functions.invoke = function (functionName, options) {
      if (!agentFunctions.has(String(functionName || "")) || typeof AbortController !== "function") {
        return originalInvoke(functionName, options);
      }

      const invokeOptions = options && typeof options === "object" ? options : {};
      const controller = new AbortController();
      const externalSignal = invokeOptions.signal;
      let timedOut = false;
      const forwardExternalAbort = function () {
        controller.abort();
      };

      if (externalSignal) {
        if (externalSignal.aborted) forwardExternalAbort();
        else externalSignal.addEventListener("abort", forwardExternalAbort, { once: true });
      }

      const timeoutId = setTimeout(function () {
        timedOut = true;
        controller.abort();
      }, requestTimeoutMs);

      let request;
      try {
        request = originalInvoke(functionName, Object.assign({}, invokeOptions, { signal: controller.signal }));
      } catch (error) {
        clearTimeout(timeoutId);
        if (externalSignal) externalSignal.removeEventListener("abort", forwardExternalAbort);
        throw error;
      }

      return Promise.resolve(request).then(function (result) {
        if (timedOut && (!result || result.error || !result.data)) {
          return {
            data: null,
            error: new Error("Einstein did not receive a response within 45 seconds. Check your connection and try again."),
            response: result && result.response
          };
        }
        return result;
      }).finally(function () {
        clearTimeout(timeoutId);
        if (externalSignal) externalSignal.removeEventListener("abort", forwardExternalAbort);
      });
    };

    wrappedClients.add(functions);
    return client;
  };

  window.__EM_ASK_SEND_TIMEOUT_GUARD__ = true;
})();
