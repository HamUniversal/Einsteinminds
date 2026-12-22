/* Einstein Minds — Ask message tools and voice selector.
   Loaded after the main app so the existing chat renderer and authenticated Supabase client are reused. */
(function () {
  "use strict";

  if (window.__EM_ASK_MESSAGE_VOICES__) return;
  if (typeof msgNode !== "function" || typeof emGetSupabase !== "function") return;

  const VOICE_STORAGE_KEY = "emAskVoicePreference.v1";
  const VOICES = {
    einstein: { label: "Einstein · adult male, deep American English", shortLabel: "Einstein" },
    mira: { label: "Mira · adult female, gentle British English", shortLabel: "Mira" }
  };
  const MAX_CACHE_ITEMS = 8;
  const speechCache = new Map();
  let speechRequestBusy = false;
  let activeAudio = null;
  let activeAudioUrl = "";

  function selectedVoice() {
    try {
      const value = localStorage.getItem(VOICE_STORAGE_KEY);
      return value === "mira" ? "mira" : "einstein";
    } catch (_) {
      return "einstein";
    }
  }

  function speechText(message) {
    if (!message) return "";
    if (message.role === "user") return String(askCleanDisplayText(message.text) || "").trim();
    const parts = [
      askCleanDisplayText(message.lead),
      ...(Array.isArray(message.steps) ? message.steps.map(askCleanDisplayText) : [])
    ].filter(Boolean);
    return parts.join("\n\n").trim();
  }

  function cacheKey(voice, text) {
    const learnerId = state.user && (state.user.id || state.user.uid) || "device";
    return String(learnerId) + "\u0000" + voice + "\u0000" + text;
  }

  function cacheAudio(key, blob) {
    if (speechCache.has(key)) speechCache.delete(key);
    speechCache.set(key, blob);
    while (speechCache.size > MAX_CACHE_ITEMS) {
      const oldest = speechCache.keys().next().value;
      speechCache.delete(oldest);
    }
  }

  function stopCurrentAudio() {
    if (activeAudio) {
      try { activeAudio.pause(); activeAudio.removeAttribute("src"); activeAudio.load(); } catch (_) {}
      activeAudio = null;
    }
    if (activeAudioUrl) {
      try { URL.revokeObjectURL(activeAudioUrl); } catch (_) {}
      activeAudioUrl = "";
    }
  }

  function showToast(message, icon) {
    if (typeof toast === "function") toast(message, icon || "info");
  }

  async function copyToClipboard(value) {
    const text = String(value || "");
    if (!text) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
      } else {
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Clipboard unavailable");
      }
      showToast("Copied to clipboard.", "check");
    } catch (_) {
      showToast("Copy is unavailable in this browser.", "info");
    }
  }

  function makeAction(icon, label, title, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "em-message-action";
    button.title = title;
    button.setAttribute("aria-label", title || label);
    button.innerHTML = svgIco(icon, 14) + "<span>" + label + "</span>";
    button.addEventListener("click", handler);
    return button;
  }

  async function readAloud(message, messageBubble, button) {
    const text = speechText(message);
    if (!text) {
      showToast("There is no response text to read aloud.", "info");
      return;
    }
    if (text.length > 3000) {
      showToast("This response is too long to play at once. Select a shorter section.", "info");
      return;
    }

    const voice = selectedVoice();
    const key = cacheKey(voice, text);
    let blob = speechCache.get(key);

    stopCurrentAudio();
    const oldPlayer = messageBubble.querySelector(".em-message-player");
    if (oldPlayer) oldPlayer.remove();

    if (!blob) {
      if (speechRequestBusy) {
        showToast("Another voice request is already being prepared.", "info");
        return;
      }
      speechRequestBusy = true;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      try {
        const client = await emGetSupabase();
        const result = await client.functions.invoke("ask-voice", {
          body: { text, voice }
        });
        if (result.error) {
          let messageText = "Speech generation is temporarily unavailable.";
          try {
            const response = result.error.context;
            const payload = response && typeof response.clone === "function"
              ? await response.clone().json()
              : null;
            if (payload && typeof payload.error === "string") messageText = payload.error;
          } catch (_) {}
          throw new Error(messageText);
        }
        if (result.data instanceof Blob) {
          // Supabase FunctionsClient parses application/octet-stream as Blob; retag it for HTMLAudioElement.
          blob = new Blob([result.data], { type: "audio/mpeg" });
        } else if (result.data instanceof ArrayBuffer || ArrayBuffer.isView(result.data)) {
          blob = new Blob([result.data], { type: "audio/mpeg" });
        } else {
          throw new Error("The voice service returned an unreadable audio file.");
        }
        if (!blob.size) throw new Error("The voice service returned empty audio.");
        cacheAudio(key, blob);
      } catch (error) {
        showToast(error && error.message ? error.message : "Speech generation is temporarily unavailable.", "info");
        return;
      } finally {
        speechRequestBusy = false;
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }

    if (!messageBubble.isConnected) return;
    try {
      const url = URL.createObjectURL(blob);
      const playerWrap = document.createElement("div");
      playerWrap.className = "em-message-player";
      playerWrap.setAttribute("aria-label", "Audio response player");
      const player = document.createElement("audio");
      player.controls = true;
      player.preload = "metadata";
      player.src = url;
      player.setAttribute("aria-label", "Einstein response audio");
      playerWrap.appendChild(player);
      messageBubble.appendChild(playerWrap);
      activeAudio = player;
      activeAudioUrl = url;
      player.addEventListener("ended", () => {
        if (activeAudio === player) activeAudio = null;
      }, { once: true });
      player.addEventListener("error", () => {
        if (activeAudio === player) activeAudio = null;
        showToast("This audio could not be played. Please try again.", "info");
      }, { once: true });
      try { await player.play(); } catch (_) {
        // Native audio controls remain available when automatic playback is blocked.
      }
      playerWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (_) {
      showToast("Audio playback is not available in this browser.", "info");
    }
  }

  function refreshAnswer(message) {
    if (typeof askRequestBusy !== "undefined" && askRequestBusy) {
      showToast("Please wait for the current answer to finish.", "info");
      return;
    }
    const index = Array.isArray(state.chat) ? state.chat.indexOf(message) : -1;
    if (index < 0) return;
    let question = null;
    for (let i = index - 1; i >= 0; i--) {
      const candidate = state.chat[i];
      if (candidate && candidate.role === "user" && String(candidate.text || "").trim()) {
        question = String(candidate.text).trim();
        break;
      }
    }
    if (!question) {
      showToast("The original question could not be found.", "info");
      return;
    }
    const input = $("#askInput");
    if (!input) return;
    if (String(input.value || "").trim()) {
      showToast("Send or clear your draft before refreshing an earlier answer.", "info");
      input.focus();
      return;
    }
    input.value = question;
    input.style.height = "auto";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    void sendAsk();
  }

  const originalMsgNode = msgNode;
  msgNode = function (message) {
    const node = originalMsgNode(message);
    const bubble = node && node.querySelector ? node.querySelector(".bubble") : null;
    if (!bubble || !message || !speechText(message)) return node;

    const actions = document.createElement("div");
    actions.className = "em-message-actions";
    actions.setAttribute("aria-label", "Message actions");
    actions.appendChild(makeAction("copy", "Copy", "Copy this message", () => {
      void copyToClipboard(speechText(message));
    }));

    if (message.role !== "user") {
      actions.appendChild(makeAction("volume2", "Listen", "Listen to this Einstein response", button => {
        void readAloud(message, bubble, button);
      }));
      const messageIndex = Array.isArray(state.chat) ? state.chat.indexOf(message) : -1;
      const hasEarlierQuestion = messageIndex > 0 && state.chat.slice(0, messageIndex)
        .some(item => item && item.role === "user" && String(item.text || "").trim());
      if (hasEarlierQuestion) {
        actions.appendChild(makeAction("refresh", "Refresh", "Generate another answer to the same question", () => {
          refreshAnswer(message);
        }));
      }
    }
    bubble.appendChild(actions);
    return node;
  };

  const originalPaintChat = paintChat;
  paintChat = function () {
    stopCurrentAudio();
    return originalPaintChat.apply(this, arguments);
  };

  function mountVoicePicker() {
    const composerBar = $(".composer-bar");
    if (!composerBar || composerBar.querySelector(".em-voice-control")) return;
    const quota = $("#askQuota");
    const wrapper = document.createElement("div");
    wrapper.className = "em-voice-control";
    const label = document.createElement("label");
    label.textContent = "Listen voice";
    label.setAttribute("for", "emAskVoiceSelect");
    const select = document.createElement("select");
    select.id = "emAskVoiceSelect";
    select.setAttribute("aria-label", "Choose the voice used for Listen");
    Object.keys(VOICES).forEach(value => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = VOICES[value].label;
      select.appendChild(option);
    });
    select.value = selectedVoice();
    select.addEventListener("change", () => {
      const value = select.value === "mira" ? "mira" : "einstein";
      try { localStorage.setItem(VOICE_STORAGE_KEY, value); } catch (_) {}
      stopCurrentAudio();
    });
    wrapper.append(label, select);
    if (quota) composerBar.insertBefore(wrapper, quota);
    else composerBar.insertBefore(wrapper, composerBar.firstChild);
  }

  const styles = document.createElement("style");
  styles.textContent = [
    ".em-message-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.25rem;margin-top:.65rem;padding-top:.45rem;border-top:1px solid var(--hair-soft)}",
    ".em-message-action{display:inline-flex;align-items:center;justify-content:center;gap:.32rem;min-height:1.8rem;padding:.22rem .45rem;border:1px solid transparent;border-radius:var(--r-pill);background:transparent;color:var(--ink-3);font:inherit;font-size:.74rem;font-weight:560;cursor:pointer;transition:color var(--dur) var(--ease),background var(--dur) var(--ease)}",
    ".em-message-action:hover:not(:disabled){color:var(--accent);background:var(--elev-2)}",
    ".em-message-action:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
    ".em-message-action:disabled{opacity:.45;cursor:wait}",
    ".em-message-player{width:min(100%,27rem);margin-top:.55rem}",
    ".em-message-player audio{display:block;width:100%;height:2.55rem}",
    ".em-voice-control{display:inline-flex;align-items:center;gap:.38rem;min-width:0;margin-inline-end:auto}",
    ".em-voice-control label{color:var(--ink-3);font-size:.72rem;font-weight:600;white-space:nowrap}",
    ".em-voice-control select{max-width:19rem;min-width:0;height:1.9rem;padding:0 .5rem;border:1px solid var(--hair);border-radius:var(--r-pill);background:var(--elev-2);color:var(--ink-2);font:inherit;font-size:.75rem}",
    "@media(max-width:540px){.em-voice-control{max-width:100%}.em-voice-control select{max-width:14rem;font-size:.7rem}}"
  ].join("");
  document.head.appendChild(styles);
  mountVoicePicker();
  window.addEventListener("pagehide", stopCurrentAudio, { once: true });

  window.__EM_ASK_MESSAGE_VOICES__ = true;
})();
