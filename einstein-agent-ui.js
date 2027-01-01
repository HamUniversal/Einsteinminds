/* Einstein Agent UI add-on.
 * Extends the existing vanilla app without introducing a second frontend framework.
 * The backend remains fail-closed; this screen never claims email/calendar access.
 */
(function () {
  "use strict";

  if (document.getElementById("page-agent")) return;

  const section = document.createElement("section");
  section.className = "page";
  section.id = "page-agent";
  section.dataset.page = "agent";
  section.innerHTML = `
    <div class="page-head">
      <div class="micro eyebrow">Einstein Minds · Early access</div>
      <h2>Einstein Agent</h2>
      <p>Ask learning questions, explore public curriculum and resources, write, plan, triage pasted emails, or draft replies.</p>
    </div>
    <div class="agent-workspace">
      <div class="agent-capability-note" role="note">
        <strong>Available in this pilot</strong>
        <span>Learning help, public resource search, writing, pasted-email triage and draft-only replies.</span>
        <span class="agent-future-note">Direct inbox access, automatic sorting, email sending and calendar connections are not active yet.</span>
      </div>
      <form id="agentForm" class="agent-composer">
        <label for="agentInput">What would you like Einstein to help with?</label>
        <textarea id="agentInput" rows="3" maxlength="4000" placeholder="For example: Find beginner-friendly resources about fractions." required></textarea>
        <div class="agent-composer-foot">
          <span class="small muted">Up to 4,000 characters · Your request is not saved as chat history.</span>
          <button id="agentSend" class="btn btn-accent" type="submit">Ask Einstein</button>
        </div>
      </form>
      <div class="agent-suggestions" aria-label="Example requests">
        <button type="button" class="pill pill-sm" data-agent-prompt="Find beginner-friendly science learning resources.">Find learning resources</button>
        <button type="button" class="pill pill-sm" data-agent-prompt="Explain how fractions work with a simple example.">Explain a topic</button>
        <button type="button" class="pill pill-sm" data-agent-prompt="Triage the email messages below. For each message, assign one category (Urgent, Action required, Waiting for reply, FYI/Newsletter, or Other), give a one-sentence reason, suggest the next action, and list the highest priorities first. This is analysis only; do not claim to change mailbox labels or messages. Use only the pasted text:

[Paste the email messages here]">Triage pasted emails</button>
        <button type="button" class="pill pill-sm" data-agent-prompt="Draft a concise, polite reply to this email. Use only the facts provided, do not invent commitments, and put placeholders where details are missing:

[Paste the email text here]">Draft an email reply</button>
        <button type="button" class="pill pill-sm" data-agent-prompt="Show me the available curriculum systems and profiles.">Explore curricula</button>
      </div>
      <div id="agentStatus" class="agent-status" role="status" aria-live="polite" hidden></div>
      <section id="agentReplyPanel" class="agent-reply-panel" aria-label="Einstein Agent response" hidden>
        <div class="agent-reply-heading">
          <strong>Einstein's response</strong>
          <button id="agentNewRequest" class="btn btn-ghost btn-sm" type="button">New request</button>
        </div>
        <div id="agentReply" class="agent-reply" tabindex="-1"></div>
      </section>
      <p class="agent-privacy-note">Your request is processed by Einstein Minds’ configured AI provider. Do not paste passwords, access tokens or highly sensitive information. Einstein cannot access your inbox, sort mailbox messages, send email, change calendars or perform external actions.</p>
    </div>`;

  const main = document.getElementById("main");
  if (!main) return;
  const footer = main.querySelector(".ai-visibility-links");
  main.insertBefore(section, footer || null);

  const style = document.createElement("style");
  style.id = "einstein-agent-ui-style";
  style.textContent = `
    .agent-workspace{width:100%;max-width:52rem;display:flex;flex-direction:column;gap:1rem}
    .agent-capability-note{display:flex;flex-direction:column;gap:.25rem;padding:1rem 1.1rem;border:1px solid var(--hair);border-radius:var(--r-card);background:var(--elev-1);font-size:.88rem}
    .agent-capability-note strong{font-weight:650}
    .agent-capability-note span{color:var(--ink-2)}
    .agent-capability-note .agent-future-note{font-size:.78rem;color:var(--ink-3);margin-top:.15rem}
    .agent-composer{display:flex;flex-direction:column;gap:.55rem;padding:1rem 1.1rem;border:1px solid var(--hair);border-radius:var(--r-card);background:var(--surface)}
    .agent-composer label{font-size:.88rem;font-weight:600}
    .agent-composer textarea{width:100%;min-height:6rem;resize:vertical;padding:.8rem;border:1px solid var(--hair);border-radius:var(--r-ctrl);background:var(--field);color:var(--ink);line-height:1.5}
    .agent-composer textarea:focus{outline:none;box-shadow:var(--ring)}
    .agent-composer-foot{display:flex;align-items:center;justify-content:space-between;gap:.8rem;flex-wrap:wrap}
    .agent-suggestions{display:flex;gap:.45rem;flex-wrap:wrap}
    .agent-status{padding:.7rem .85rem;border-radius:var(--r-ctrl);background:var(--elev-1);color:var(--ink-2);font-size:.85rem}
    .agent-status[hidden],.agent-reply-panel[hidden]{display:none!important}
    .agent-reply-panel{padding:1rem 1.1rem;border:1px solid var(--hair);border-radius:var(--r-card);background:var(--surface)}
    .agent-reply-heading{display:flex;align-items:center;justify-content:space-between;gap:.6rem;margin-bottom:.65rem}
    .agent-reply{font-size:.94rem;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
    .agent-privacy-note{font-size:.76rem;color:var(--ink-3);line-height:1.5}
    @media(max-width:540px){.agent-composer-foot{align-items:stretch}.agent-composer-foot .btn{width:100%}}
  `;
  document.head.appendChild(style);

  if (typeof NAV_MAIN !== "undefined" && Array.isArray(NAV_MAIN) && !NAV_MAIN.some(item => item.r === "agent")) {
    NAV_MAIN.push({ r: "agent", icon: "ask", k: "nav.ask" });
  }
  if (typeof NAV_LOOKUP !== "undefined" && NAV_LOOKUP) NAV_LOOKUP.agent = "nav.ask";

  if (typeof renderSidebar === "function") {
    const originalRenderSidebar = renderSidebar;
    renderSidebar = function () {
      originalRenderSidebar();
      const item = document.querySelector('.nav-item[data-route="agent"]');
      if (item) {
        item.setAttribute("aria-label", "Einstein Agent");
        item.setAttribute("title", "Einstein Agent");
        const label = item.querySelector(".ni-txt");
        if (label) label.textContent = "Einstein Agent";
      }
    };
  }

  if (typeof applyHash === "function") {
    const originalApplyHash = applyHash;
    applyHash = function () {
      const route = (location.hash || "").replace(/^#\/?/, "").split("/")[0];
      if (route === "agent") {
        state.route = "agent";
        return;
      }
      originalApplyHash();
    };
  }

  if (typeof render === "function") {
    const originalRender = render;
    render = function () {
      if (state.route !== "agent") return originalRender();
      document.querySelectorAll(".page").forEach(page => {
        page.classList.toggle("on", page.getAttribute("data-page") === "agent");
      });
      document.querySelectorAll(".nav-item[data-route]").forEach(item => {
        item.classList.toggle("on", item.getAttribute("data-route") === "agent");
      });
      if (typeof enforceOwner === "function") enforceOwner();
      if (typeof applyI18nStatic === "function") applyI18nStatic();
    };
  }

  const form = document.getElementById("agentForm");
  const input = document.getElementById("agentInput");
  const send = document.getElementById("agentSend");
  const status = document.getElementById("agentStatus");
  const replyPanel = document.getElementById("agentReplyPanel");
  const reply = document.getElementById("agentReply");
  let busy = false;

  function showStatus(message) {
    status.textContent = message;
    status.hidden = false;
  }

  function setBusy(value) {
    busy = value;
    send.disabled = value;
    send.textContent = value ? "Working…" : "Ask Einstein";
    input.disabled = value;
  }

  async function submitRequest(event) {
    event.preventDefault();
    if (busy) return;
    const message = input.value.trim();
    if (!message) {
      showStatus("Enter a request first.");
      input.focus();
      return;
    }

    setBusy(true);
    status.hidden = true;
    replyPanel.hidden = true;

    try {
      if (typeof emGetSupabase !== "function") throw new Error("account_service_unavailable");
      const sb = await emGetSupabase();
      const { data: sessionData, error: sessionError } = await sb.auth.getSession();
      if (sessionError) throw new Error("sign_in_required");
      if (!sessionData || !sessionData.session || !sessionData.session.access_token) {
        throw new Error("sign_in_required");
      }

      const { data, error } = await sb.functions.invoke("einstein-agent", {
        body: {
          message,
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        }
      });
      if (error) {
        const httpStatus = error.context && Number(error.context.status);
        let serverCode = "";
        try {
          if (error.context && typeof error.context.clone === "function") {
            const payload = await error.context.clone().json();
            serverCode = String(payload && (payload.error || payload.code) || "");
          }
        } catch (_) {}
        if (serverCode === "einstein_agent_not_enabled") throw new Error("agent_not_enabled");
        if (serverCode === "daily_quota_reached" || httpStatus === 429) throw new Error("rate_limited");
        if (httpStatus === 401 || ["authentication_required", "invalid_session", "SESSION_CONTEXT_INVALID", "SESSION_REVOKED_OR_ACCOUNT_HELD"].includes(serverCode)) throw new Error("sign_in_required");
        if (serverCode === "usage_limit_unavailable" || serverCode === "SESSION_STATE_UNAVAILABLE") throw new Error("account_check_unavailable");
        throw new Error("agent_unavailable");
      }
      if (!data || typeof data.reply !== "string" || !data.reply.trim()) {
        if (data && data.error === "einstein_agent_not_enabled") throw new Error("agent_not_enabled");
        if (data && data.error === "daily_quota_reached") throw new Error("rate_limited");
        if (data && data.error === "usage_limit_unavailable") throw new Error("account_check_unavailable");
        throw new Error("agent_unavailable");
      }

      reply.textContent = data.reply.trim();
      replyPanel.hidden = false;
      status.hidden = true;
      reply.focus();
    } catch (error) {
      const messages = {
        sign_in_required: "Please sign in to Einstein Minds to use Einstein Agent.",
        agent_not_enabled: "Einstein Agent is still in controlled development and is not enabled yet.",
        rate_limited: "You have reached today's 20-request Einstein Agent limit. Your allowance is shared with the free Ask Einstein daily quota.",
        account_check_unavailable: "Einstein Minds could not verify your account access or usage allowance. Please try again later.",
        agent_unavailable: "Einstein Agent is temporarily unavailable. Your request has not been saved."
      };
      showStatus(messages[error && error.message] || messages.agent_unavailable);
    } finally {
      setBusy(false);
    }
  }

  form.addEventListener("submit", submitRequest);
  document.querySelectorAll("[data-agent-prompt]").forEach(button => {
    button.addEventListener("click", () => {
      input.value = button.getAttribute("data-agent-prompt") || "";
      input.focus();
    });
  });
  document.getElementById("agentNewRequest").addEventListener("click", () => {
    input.value = "";
    reply.textContent = "";
    replyPanel.hidden = true;
    status.hidden = true;
    input.focus();
  });

  // The main app boots before this add-on script loads. Repaint the sidebar so
  // the new route appears immediately, and honor a direct #/agent deep link.
  if (typeof renderSidebar === "function") renderSidebar();
  const requestedRoute = (location.hash || "").replace(/^#\/?/, "").split("/")[0];
  if (requestedRoute === "agent" && typeof gateOpen === "function" && typeof wizardOpen === "function"
      && !gateOpen() && !wizardOpen() && typeof applyHash === "function" && typeof render === "function") {
    applyHash();
    render();
  }
})();
