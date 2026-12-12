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
