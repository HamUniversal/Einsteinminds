/* Admin-only live mailbox panel for Einstein Agent.
 * Inbox changes are intentionally unavailable: only read, triage and draft-save are exposed.
 */
(function () {
  "use strict";
  const page = document.getElementById("page-agent");
  if (!page || document.getElementById("agent-mail-panel")) return;

  const panel = document.createElement("section");
  panel.id = "agent-mail-panel";
  panel.className = "agent-mail-panel";
  panel.innerHTML = `
    <div class="agent-mail-head">
      <div>
        <div class="micro eyebrow">Owner mailbox · Controlled access</div>
        <h3>Email assistant</h3>
        <p>Read and prioritize the approved Einstein Minds mailbox. Replies are saved as drafts only.</p>
      </div>
      <div class="agent-mail-actions">
        <button id="agentMailLoad" class="btn btn-ghost btn-sm" type="button">Load inbox</button>
        <button id="agentMailTriage" class="btn btn-accent btn-sm" type="button">Prioritize emails</button>
      </div>
    </div>
    <p class="agent-mail-privacy">When you prioritize or draft a reply, selected email content is processed by Einstein Minds’ configured AI provider. Einstein will not send, forward, move, archive or delete messages.</p>
    <div id="agentMailStatus" class="agent-status" role="status" aria-live="polite" hidden></div>
    <div id="agentMailList" class="agent-mail-list" aria-live="polite"></div>
    <form id="agentMailDraftForm" class="agent-mail-draft" hidden>
      <div class="agent-mail-draft-title"><strong id="agentMailDraftTitle">Draft a reply</strong></div>
      <label for="agentMailReplyInstructions">What should Einstein say?</label>
      <textarea id="agentMailReplyInstructions" rows="3" maxlength="1200" placeholder="For example: Thank them, confirm receipt, and say we will review the proposal."></textarea>
      <div class="agent-composer-foot">
        <span class="small muted">Einstein saves a draft; nothing is sent.</span>
        <div class="agent-mail-actions">
          <button id="agentMailCancelDraft" class="btn btn-ghost btn-sm" type="button">Cancel</button>
          <button id="agentMailSaveDraft" class="btn btn-accent btn-sm" type="submit">Create draft</button>
        </div>
      </div>
    </form>
  `;
  const composer = page.querySelector(".agent-composer");
  if (composer) composer.insertAdjacentElement("afterend", panel);
  else page.appendChild(panel);

  const style = document.createElement("style");
  style.id = "einstein-agent-mail-ui-style";
  style.textContent = `
    .agent-mail-panel{width:100%;max-width:52rem;display:flex;flex-direction:column;gap:.8rem;padding:1rem 1.1rem;border:1px solid var(--hair);border-radius:var(--r-card);background:var(--surface)}
    .agent-mail-head{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}
    .agent-mail-head h3{margin:.1rem 0 .25rem;font-size:1.05rem}
    .agent-mail-head p,.agent-mail-privacy{margin:0;color:var(--ink-3);font-size:.78rem;line-height:1.5}
    .agent-mail-actions{display:flex;gap:.45rem;flex-wrap:wrap}
    .agent-mail-list{display:flex;flex-direction:column;gap:.55rem}
    .agent-mail-item{display:flex;flex-direction:column;gap:.35rem;padding:.75rem;border:1px solid var(--hair);border-radius:var(--r-ctrl);background:var(--elev-1)}
    .agent-mail-item-top{display:flex;justify-content:space-between;align-items:flex-start;gap:.6rem;flex-wrap:wrap}
    .agent-mail-item strong{font-size:.88rem}
    .agent-mail-meta{font-size:.75rem;color:var(--ink-3)}
    .agent-mail-summary{font-size:.84rem;line-height:1.5;color:var(--ink-2)}
    .agent-mail-draft{display:flex;flex-direction:column;gap:.55rem;padding:.8rem;border:1px solid var(--hair);border-radius:var(--r-ctrl)}
    .agent-mail-draft[hidden]{display:none!important}
    .agent-mail-draft textarea{width:100%;min-height:5rem;resize:vertical;padding:.75rem;border:1px solid var(--hair);border-radius:var(--r-ctrl);background:var(--field);color:var(--ink)}
    .agent-mail-draft-title{font-size:.9rem}
    @media(max-width:540px){.agent-mail-head{align-items:stretch}.agent-mail-actions{width:100%}.agent-mail-actions .btn{flex:1}}
  `;
  document.head.appendChild(style);

  const loadButton = document.getElementById("agentMailLoad");
  const triageButton = document.getElementById("agentMailTriage");
  const status = document.getElementById("agentMailStatus");
  const list = document.getElementById("agentMailList");
  const draftForm = document.getElementById("agentMailDraftForm");
  const draftTitle = document.getElementById("agentMailDraftTitle");
  const replyInstructions = document.getElementById("agentMailReplyInstructions");
  const saveDraftButton = document.getElementById("agentMailSaveDraft");
  let selectedUid = null;
  let busy = false;

  function statusText(message) {
    status.textContent = message;
    status.hidden = false;
  }

  function setBusy(value) {
    busy = value;
    loadButton.disabled = value;
    triageButton.disabled = value;
    saveDraftButton.disabled = value;
    loadButton.textContent = value ? "Working…" : "Load inbox";
    triageButton.textContent = value ? "Working…" : "Prioritize emails";
  }

  async function callMail(body) {
    if (typeof emGetSupabase !== "function") throw new Error("mail_unavailable");
    const sb = await emGetSupabase();
    const { data: sessionData, error: sessionError } = await sb.auth.getSession();
    if (sessionError || !sessionData?.session?.access_token) throw new Error("sign_in_required");
    const { data, error } = await sb.functions.invoke("einstein-agent-mail", { body });
    if (error) {
      const statusCode = Number(error.context?.status || 0);
      let serverCode = "";
      try {
        if (typeof error.context?.clone === "function") {
          const payload = await error.context.clone().json();
          serverCode = String(payload?.error || payload?.code || "");
        }
      } catch (_) {}
      if (statusCode === 401 || serverCode === "authentication_required" || serverCode === "invalid_session") throw new Error("sign_in_required");
      if (statusCode === 403 || serverCode === "admin_access_required") throw new Error("admin_only");
      if (serverCode === "mail_agent_not_enabled" || serverCode === "mail_agent_not_configured") throw new Error("not_ready");
      throw new Error("mail_unavailable");
    }
    if (!data) throw new Error("mail_unavailable");
    if (data.error) {
      if (data.error === "admin_access_required") throw new Error("admin_only");
      if (data.error === "mail_agent_not_enabled" || data.error === "mail_agent_not_configured") throw new Error("not_ready");
      throw new Error("mail_unavailable");
    }
    return data;
  }

  function addText(parent, tag, value, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = String(value || "");
    parent.appendChild(element);
    return element;
  }

  function openDraft(uid, subject) {
    selectedUid = uid;
    draftTitle.textContent = "Draft reply · " + subject;
    replyInstructions.value = "";
    draftForm.hidden = false;
    replyInstructions.focus();
  }

  function renderInbox(messages, triageItems) {
    list.replaceChildren();
    const triageMap = new Map((triageItems || []).map(item => [Number(item.uid), item]));
    if (!Array.isArray(messages) || !messages.length) {
      addText(list, "p", "Your inbox is empty, or no messages were returned.");
      return;
    }
    messages.forEach(message => {
      const item = triageMap.get(Number(message.uid));
      const card = document.createElement("article");
      card.className = "agent-mail-item";
      const top = document.createElement("div");
      top.className = "agent-mail-item-top";
      const title = document.createElement("strong");
      title.textContent = message.subject || "(no subject)";
      top.appendChild(title);
      if (item) {
        const badge = document.createElement("span");
        badge.className = "pill pill-sm";
        badge.textContent = item.category;
        top.appendChild(badge);
      }
      card.appendChild(top);
      addText(card, "div", (message.from_name ? message.from_name + " · " : "") + (message.from || "Unknown sender") + (message.date ? " · " + message.date : ""), "agent-mail-meta");
      if (item) {
        addText(card, "p", item.summary, "agent-mail-summary");
        addText(card, "p", "Suggested next step: " + item.next_action, "agent-mail-meta");
      }
      const actions = document.createElement("div");
      actions.className = "agent-mail-actions";
      const draftButton = document.createElement("button");
      draftButton.type = "button";
      draftButton.className = "btn btn-ghost btn-sm";
      draftButton.textContent = "Draft reply";
      draftButton.addEventListener("click", () => openDraft(Number(message.uid), message.subject || "(no subject)"));
      actions.appendChild(draftButton);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  async function loadInbox(triage) {
    if (busy) return;
    setBusy(true);
    status.hidden = true;
    draftForm.hidden = true;
    list.replaceChildren();
    try {
      const data = await callMail(triage ? { action: "triage", limit: 10 } : { action: "inbox", limit: 15 });
      if (triage) {
        const items = Array.isArray(data.items) ? data.items : [];
        const messages = items.map(item => ({
          uid: item.uid,
          subject: item.summary || "Email",
          from: "",
          date: "",
        }));
        // The triage endpoint returns safe summaries and actions without exposing
        // full email bodies to the browser.
        renderInbox(messages, items);
        if (!items.length) statusText("No messages to prioritize.");
      } else {
        renderInbox(data.messages || []);
        statusText("Loaded " + (data.messages || []).length + " messages from hello@einsteinminds.com.");
      }
    } catch (error) {
      const messages = {
        sign_in_required: "Sign in to Einstein Minds first.",
        admin_only: "The connected mailbox is restricted to authorized Einstein Minds administrators.",
        not_ready: "Live mailbox access is not enabled yet. Secure provider setup and owner approval are still required.",
        mail_unavailable: "The mailbox service is temporarily unavailable.",
      };
      statusText(messages[error?.message] || messages.mail_unavailable);
    } finally {
      setBusy(false);
    }
  }

  loadButton.addEventListener("click", () => loadInbox(false));
  triageButton.addEventListener("click", () => loadInbox(true));
  document.getElementById("agentMailCancelDraft").addEventListener("click", () => {
    selectedUid = null;
    draftForm.hidden = true;
  });
  draftForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !selectedUid) return;
    const instructions = replyInstructions.value.trim();
    if (instructions.length < 3) {
      statusText("Add a short instruction for the reply first.");
      replyInstructions.focus();
      return;
    }
    setBusy(true);
    try {
      const data = await callMail({ action: "draft_reply", uid: selectedUid, instructions });
      const draft = data.draft || {};
      statusText("Reply saved to Drafts for " + (draft.to || "the original sender") + ". Nothing was sent.");
      draftForm.hidden = true;
      selectedUid = null;
    } catch (error) {
      statusText(error?.message === "admin_only"
        ? "The connected mailbox is restricted to authorized Einstein Minds administrators."
        : error?.message === "not_ready"
          ? "Live mailbox access is not enabled yet. Secure provider setup and owner approval are still required."
          : "Could not save the reply draft. Nothing was sent.");
    } finally {
      setBusy(false);
    }
  });
})();
