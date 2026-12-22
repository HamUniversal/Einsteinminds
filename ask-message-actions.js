/* Einstein Minds — Ask message tools and voice preferences.
   Loads after the main app and reuses its authenticated Supabase client and settings surface. */
/* Convert the visible answer to clean prose before sending it to speech synthesis. */
function emCleanSpokenText(value) {
  let text = String(value == null ? "" : value);
  text = text.replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g, " ");
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\((?:https?:\/\/[^)\s]+)[^)]*\)/gi, "$1");
  text = text.replace(/<https?:\/\/[^>]+>/gi, " ");
  text = text.replace(/https?:\/\/[^\s)]+/gi, " ");
  text = text.replace(/<[^>]*>/g, " ");
  text = text.replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/gm, " ");
  text = text.replace(/^[ \t]{0,3}#{1,6}[ \t]*/gm, "");
  text = text.replace(/^[ \t]*>+[ \t]?/gm, "");
  text = text.replace(/^[ \t]*(?:[-+*•▪][ \t]+|\d+[.)][ \t]+)/gm, "");
  text = text.replace(/\*\*([\s\S]*?)\*\*/g, "$1");
  text = text.replace(/__([\s\S]*?)__/g, "$1");
  text = text.replace(/~~([\s\S]*?)~~/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  text = text.replace(/_([^_\n]+)_/g, "$1");
  text = text.replace(/\\([*_#\x60])/g, "$1");
  text = text.replace(/([A-Za-z0-9)])\s*\*\s*([A-Za-z0-9(])/g, "$1 times $2");
  text = text.replace(/[*\x60#]/g, " ");
  text = text.replace(/^[ \t]*(?:answer|response|explanation|summary)[ \t]*:[ \t]*/gim, "");
  text = text.replace(/\|/g, ", ");
  text = text.replace(/&nbsp;|&#160;/gi, " ");
  text = text.replace(/&amp;/gi, " and ");
  text = text.replace(/&lt;/gi, " less than ");
  text = text.replace(/&gt;/gi, " greater than ");
  text = text.replace(/&#42;|&#x2a;|&ast;/gi, " ");
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  return text.replace(/[ \t]{2,}/g, " ").trim();
}

function emBuildSpokenText(message, cleanDisplayText) {
  if (!message) return "";
  const cleanDisplay = typeof cleanDisplayText === "function"
    ? cleanDisplayText
    : value => String(value == null ? "" : value);
  const fields = message.role === "user"
    ? [message.text]
    : [message.lead, ...(Array.isArray(message.steps) ? message.steps : [])];
  const spoken = [];
  const seen = new Set();

  fields.forEach(value => {
    const cleaned = emCleanSpokenText(cleanDisplay(value));
    if (!cleaned) return;
    const lines = cleaned.split(/\n+/);
    lines.forEach(line => {
      const sentences = line.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || [line];
      sentences.forEach(sentence => {
        const part = sentence.replace(/\s+/g, " ").trim();
        const key = part.toLowerCase().replace(/[\s.,!?;:'"“”‘’()[\]{}<>/\\|*_~\-–—]+/g, "");
        if (!key || seen.has(key)) return;
        seen.add(key);
        spoken.push(part);
      });
    });
  });
  return spoken.join(" ").replace(/\s+([,.;!?])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

(function () {
  "use strict";

  if (window.__EM_ASK_MESSAGE_VOICES__) return;
  if (typeof msgNode !== "function" || typeof emGetSupabase !== "function") return;

  const VOICE_STORAGE_KEY = "emAskVoicePreference.v1";
  const MAX_SPEECH_CHARS = 3000;
  let activeNativeButton = null;
  let activeNativeActionKind = "listen";
  let activeNativeUtterance = null;
  let activeNativeToken = 0;
  let activeNativeChunks = [];
  let activeNativeChunkIndex = 0;

  // Keep the new Settings tab in the app's own language order.
  STR["set.voice"] = [
    "Voice", "Voz", "Voix", "Stimme", "Voce", "Voz", "Голос",
    "Ses", "الصوت", "语音", "音声", "음성", "आवाज़", "Sauti"
  ];
  STR["set.voiceSub"] = [
    "Choose the voice used when Einstein reads answers aloud.",
    "Elige la voz que se usa cuando Einstein lee las respuestas.",
    "Choisissez la voix utilisée par Einstein pour lire les réponses.",
    "Wählen Sie die Stimme, mit der Einstein Antworten vorliest.",
    "Scegli la voce che Einstein usa per leggere le risposte.",
    "Escolha a voz que Einstein usa para ler as respostas.",
    "Выберите голос, которым Эйнштейн будет читать ответы.",
    "Einstein'in yanıtları sesli okurken kullanacağı sesi seçin.",
    "اختر الصوت الذي يستخدمه أينشتاين لقراءة الإجابات.",
    "选择 Einstein 朗读答案时使用的声音。",
    "Einstein が回答を読み上げるときの声を選びます。",
    "Einstein이 답변을 읽어 줄 때 사용할 음성을 선택하세요.",
    "Einstein के उत्तर पढ़कर सुनाने के लिए आवाज़ चुनें।",
    "Chagua sauti ambayo Einstein atatumia kusoma majibu."
  ];
  STR["set.voiceEinstein"] = [
    "Einstein · adult male · deep American English",
    "Einstein · voz masculina adulta · inglés estadounidense grave",
    "Einstein · voix masculine adulte · anglais américain grave",
    "Einstein · erwachsene Männerstimme · tiefes amerikanisches Englisch",
    "Einstein · voce maschile adulta · inglese americano profondo",
    "Einstein · voz masculina adulta · inglês americano grave",
    "Эйнштейн · взрослый мужской голос · глубокий американский английский",
    "Einstein · yetişkin erkek sesi · tok Amerikan İngilizcesi",
    "أينشتاين · صوت رجالي بالغ · إنجليزية أمريكية عميقة",
    "Einstein · 成年男性 · 深沉美式英语",
    "Einstein · 成人男性 · 深みのあるアメリカ英語",
    "Einstein · 성인 남성 · 깊은 미국식 영어",
    "Einstein · वयस्क पुरुष · गहरी अमेरिकी अंग्रेज़ी",
    "Einstein · sauti ya kiume ya mtu mzima · Kiingereza cha Marekani chenye kina"
  ];
  STR["set.voiceMira"] = [
    "Mira · adult female · gentle British English",
    "Mira · voz femenina adulta · inglés británico suave",
    "Mira · voix féminine adulte · anglais britannique doux",
    "Mira · erwachsene Frauenstimme · sanftes britisches Englisch",
    "Mira · voce femminile adulta · inglese britannico dolce",
    "Mira · voz feminina adulta · inglês britânico suave",
    "Мира · взрослый женский голос · мягкий британский английский",
    "Mira · yetişkin kadın sesi · yumuşak Britanya İngilizcesi",
    "ميرا · صوت نسائي بالغ · إنجليزية بريطانية لطيفة",
    "Mira · 成年女性 · 温柔英式英语",
    "Mira · 成人女性 · やさしいイギリス英語",
    "Mira · 성인 여성 · 부드러운 영국식 영어",
    "Mira · वयस्क महिला · कोमल ब्रिटिश अंग्रेज़ी",
    "Mira · sauti ya kike ya mtu mzima · Kiingereza cha Uingereza chenye upole"
  ];
  STR["set.voicePreview"] = [
    "Preview selected voice", "Escuchar voz", "Écouter la voix", "Stimme anhören",
    "Ascolta la voce", "Ouvir voz", "Прослушать голос", "Sesi önizle",
    "استمع إلى الصوت", "试听所选声音", "選択した声を試聴", "선택한 음성 미리 듣기",
    "चुनी हुई आवाज़ सुनें", "Sikiliza sauti uliyochagua"
  ];
  STR["set.voicePreviewHint"] = [
    "Preview a short sample before returning to your conversation. Your choice is saved on this device.",
    "Escucha una muestra antes de volver a la conversación. Tu elección se guarda en este dispositivo.",
    "Écoutez un court extrait avant de revenir à la conversation. Votre choix est enregistré sur cet appareil.",
    "Hören Sie eine kurze Probe, bevor Sie zum Gespräch zurückkehren. Ihre Auswahl wird auf diesem Gerät gespeichert.",
    "Ascolta un breve esempio prima di tornare alla conversazione. La scelta viene salvata su questo dispositivo.",
    "Ouça uma pequena amostra antes de voltar à conversa. Sua escolha fica salva neste dispositivo.",
    "Прослушайте короткий образец перед возвращением к беседе. Выбор сохраняется на этом устройстве.",
    "Sohbete dönmeden önce kısa bir örnek dinleyin. Seçiminiz bu cihazda saklanır.",
    "استمع إلى عينة قصيرة قبل العودة إلى المحادثة. يُحفظ اختيارك على هذا الجهاز.",
    "返回对话前可先试听。您的选择会保存在此设备上。",
    "会話に戻る前に短いサンプルを試聴できます。選択はこの端末に保存されます。",
    "대화로 돌아가기 전에 짧은 샘플을 들어 보세요. 선택은 이 기기에 저장됩니다.",
    "बातचीत पर लौटने से पहले छोटा नमूना सुनें। आपकी पसंद इस डिवाइस पर सेव होती है।",
    "Sikiliza sampuli fupi kabla ya kurudi kwenye mazungumzo. Chaguo lako huhifadhiwa kwenye kifaa hiki."
  ];
  STR["set.voiceDeviceHint"] = [
    "Uses your device’s built-in speech voice. No OpenAI API credits are used.",
    "Usa la voz integrada de tu dispositivo. No utiliza créditos de la API de OpenAI.",
    "Utilise la voix intégrée à votre appareil. Aucun crédit API OpenAI n’est utilisé.",
    "Verwendet die integrierte Stimme Ihres Geräts. Es werden keine OpenAI-API-Guthaben verwendet.",
    "Usa la voce integrata nel dispositivo. Non utilizza crediti API OpenAI.",
    "Usa a voz integrada do seu dispositivo. Não utiliza créditos da API da OpenAI.",
    "Использует встроенный голос устройства. Кредиты API OpenAI не расходуются.",
    "Cihazınızın yerleşik sesini kullanır. OpenAI API kredisi tüketmez.",
    "يستخدم الصوت المدمج في جهازك. لا يستهلك أي رصيد من واجهة OpenAI البرمجية.",
    "使用设备内置语音，不会消耗 OpenAI API 额度。",
    "お使いのデバイスに内蔵された音声を使用します。OpenAI API クレジットは消費しません。",
    "기기에 내장된 음성을 사용합니다. OpenAI API 크레딧을 사용하지 않습니다.",
    "आपके डिवाइस की अंतर्निहित आवाज़ का उपयोग करता है। OpenAI API क्रेडिट खर्च नहीं होते।",
    "Hutumia sauti iliyojengewa ndani ya kifaa chako. Haitumii salio la API la OpenAI."
  ];

  if (Array.isArray(SET_TABS) && !SET_TABS.includes("voice")) SET_TABS.push("voice");

  function selectedVoice() {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY) === "mira" ? "mira" : "einstein";
    } catch (_) {
      return "einstein";
    }
  }

  // Browser/operating-system speech voices require no network request or API credits.
  function nativeSpeechAvailable() {
    return typeof window.speechSynthesis !== "undefined" &&
      typeof window.SpeechSynthesisUtterance === "function";
  }

  function refreshDeviceVoices() {
    if (!nativeSpeechAvailable()) return [];
    try {
      return window.speechSynthesis.getVoices() || [];
    } catch (_) {
      return [];
    }
  }

  function chooseDeviceVoice(value) {
    const voiceId = value === "mira" ? "mira" : "einstein";
    const allVoices = refreshDeviceVoices();
    const wantedLanguage = voiceId === "mira" ? "en-gb" : "en-us";
    const englishVoices = allVoices.filter(voice => /^en[-_]/i.test(String(voice.lang || "")));
    const matchingVoices = englishVoices.filter(voice =>
      String(voice.lang || "").toLowerCase().replace(/_/g, "-").startsWith(wantedLanguage)
    );
    const candidates = matchingVoices.length ? matchingVoices : englishVoices;
    const preferredNames = voiceId === "mira"
      ? ["kate", "serena", "fiona", "moira", "victoria", "tessa", "karen", "martha"]
      : ["alex", "aaron", "fred", "tom", "oliver", "james", "nathan"];
    for (const preferred of preferredNames) {
      const match = candidates.find(voice => String(voice.name || "").toLowerCase().includes(preferred));
      if (match) return match;
    }
    return candidates[0] || allVoices[0] || null;
  }

  function splitNativeSpeechText(value, maxLength = 230) {
    const sentences = String(value || "").match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
    const chunks = [];
    let current = "";
    for (const sentence of sentences) {
      const part = sentence.trim();
      if (!part) continue;
      if (part.length <= maxLength) {
        if (current && current.length + part.length + 1 > maxLength) {
          chunks.push(current);
          current = part;
        } else {
          current = current ? current + " " + part : part;
        }
        continue;
      }
      if (current) {
        chunks.push(current);
        current = "";
      }
      let segment = "";
      for (const word of part.split(/\s+/)) {
        if (segment && segment.length + word.length + 1 > maxLength) {
          chunks.push(segment);
          segment = word;
        } else {
          segment = segment ? segment + " " + word : word;
        }
      }
      if (segment) chunks.push(segment);
    }
    if (current) chunks.push(current);
    return chunks;
  }

  function setPlaybackButton(button, mode, actionKind) {
    if (!button) return;
    const preview = actionKind === "preview";
    const labels = preview
      ? { idle: "Preview selected voice", playing: "Pause preview", paused: "Resume preview" }
      : { idle: "Read aloud", playing: "Pause reading", paused: "Resume reading" };
    const label = labels[mode] || labels.idle;
    const icon = mode === "playing"
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM15 5h4v14h-4z"/></svg>'
      : mode === "paused"
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
      : svgIco("volume2", 18);
    button.innerHTML = preview ? icon + "<span>" + label + "</span>" : icon;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", mode === "playing" || mode === "paused" ? "true" : "false");
    button.dataset.playbackState = mode || "idle";
    button.classList.toggle("is-speaking", mode === "playing");
  }

  function saveVoice(value) {
    const safeValue = value === "mira" ? "mira" : "einstein";
    stopCurrentAudio();
    try { localStorage.setItem(VOICE_STORAGE_KEY, safeValue); } catch (_) {}
    renderSettings();
  }

  function toggleCurrentPlayback(button) {
    if (!button || activeNativeButton !== button) return false;
    if (!nativeSpeechAvailable()) return false;
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
        setPlaybackButton(button, "playing", activeNativeActionKind);
      } else {
        window.speechSynthesis.pause();
        setPlaybackButton(button, "paused", activeNativeActionKind);
      }
    } catch (_) {
      showToast("Device voice playback could not be controlled. Tap the sound icon to retry.", "info");
    }
    return true;
  }

  function speechText(message) {
    return emBuildSpokenText(message, askCleanDisplayText);
  }

  function stopCurrentAudio() {
    const button = activeNativeButton;
    const actionKind = activeNativeActionKind;
    activeNativeToken += 1;
    activeNativeButton = null;
    activeNativeUtterance = null;
    activeNativeChunks = [];
    activeNativeChunkIndex = 0;
    try {
      if (nativeSpeechAvailable()) window.speechSynthesis.cancel();
    } catch (_) {}
    setPlaybackButton(button, "idle", actionKind);
  }

  function showToast(message, icon) {
    if (typeof toast === "function") toast(message, icon || "info");
  }

  function startNativeSpeech(text, voiceId, mountNode, actionButton, actionKind = "listen") {
    if (!nativeSpeechAvailable()) {
      showToast("This browser does not provide a built-in speech voice. No paid voice service was started.", "info");
      return;
    }
    if (mountNode && !mountNode.isConnected) return;

    stopCurrentAudio();
    const chunks = splitNativeSpeechText(text);
    if (!chunks.length) {
      showToast("There is no response text to read aloud.", "info");
      return;
    }

    const synth = window.speechSynthesis;
    const chosenVoice = chooseDeviceVoice(voiceId);
    const token = ++activeNativeToken;
    activeNativeButton = actionButton || null;
    activeNativeActionKind = actionKind;
    activeNativeChunks = chunks;
    activeNativeChunkIndex = 0;

    const finish = () => {
      if (token !== activeNativeToken) return;
      const button = activeNativeButton;
      const kind = activeNativeActionKind;
      activeNativeButton = null;
      activeNativeUtterance = null;
      activeNativeChunks = [];
      activeNativeChunkIndex = 0;
      setPlaybackButton(button, "idle", kind);
    };

    const speakNext = () => {
      if (token !== activeNativeToken) return;
      if (activeNativeChunkIndex >= activeNativeChunks.length) {
        finish();
        return;
      }
      const utterance = new window.SpeechSynthesisUtterance(activeNativeChunks[activeNativeChunkIndex++]);
      utterance.lang = chosenVoice && chosenVoice.lang
        ? chosenVoice.lang
        : (voiceId === "mira" ? "en-GB" : "en-US");
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.rate = voiceId === "mira" ? 0.98 : 0.96;
      utterance.pitch = voiceId === "mira" ? 1.02 : 0.96;
      utterance.volume = 1;
      utterance.onstart = () => {
        if (token === activeNativeToken) {
          setPlaybackButton(activeNativeButton, "playing", activeNativeActionKind);
        }
      };
      utterance.onend = () => {
        if (token !== activeNativeToken) return;
        activeNativeUtterance = null;
        speakNext();
      };
      utterance.onerror = event => {
        if (token !== activeNativeToken) return;
        if (event && (event.error === "canceled" || event.error === "interrupted")) return;
        showToast("The device voice could not finish reading this answer. Tap the sound icon to retry.", "info");
        finish();
      };
      activeNativeUtterance = utterance;
      try {
        synth.speak(utterance);
      } catch (_) {
        showToast("The device voice could not start. Please try again.", "info");
        finish();
      }
    };

    // Call speak() directly from the learner's click, as browser gesture rules require.
    speakNext();
  }

  function readAloud(message, messageBubble, button) {
    const text = speechText(message);
    if (!text) {
      showToast("There is no response text to read aloud.", "info");
      return;
    }
    if (text.length > MAX_SPEECH_CHARS) {
      showToast("This response is too long to read aloud at once. Select a shorter section.", "info");
      return;
    }
    if (toggleCurrentPlayback(button)) return;
    startNativeSpeech(text, selectedVoice(), messageBubble, button, "listen");
  }

  function copyToClipboard(value) {
    const text = String(value || "");
    if (!text) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text)
        .then(() => showToast("Copied to clipboard.", "check"))
        .catch(() => showToast("Copy is unavailable in this browser.", "info"));
      return;
    }
    try {
      const field = document.createElement("textarea");
      field.value = text;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      field.remove();
      showToast(copied ? "Copied to clipboard." : "Copy is unavailable in this browser.", copied ? "check" : "info");
    } catch (_) {
      showToast("Copy is unavailable in this browser.", "info");
    }
  }

  function makeAction(icon, label, title, handler) {
    const button = document.createElement("button");
    const isAudioAction = label === "Listen";
    button.type = "button";
    button.className = "em-message-action" + (isAudioAction ? " em-audio-action" : "");
    button.title = isAudioAction ? "Read aloud" : title;
    button.setAttribute("aria-label", isAudioAction ? "Read aloud" : (title || label));
    button.innerHTML = svgIco(icon, isAudioAction ? 18 : 14) +
      (isAudioAction ? "" : "<span>" + label + "</span>");
    if (isAudioAction) button.dataset.playbackState = "idle";
    // Pass the actual control to handlers that manage busy/disabled state; do not pass the MouseEvent.
    button.addEventListener("click", () => handler(button));
    return button;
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

  function paintVoiceSettings(host) {
    const preferences = panel("set.voice", "set.voiceSub");
    const segmented = el("div", "seg");
    [
      { id: "einstein", label: t("set.voiceEinstein") },
      { id: "mira", label: t("set.voiceMira") }
    ].forEach(option => {
      const button = el("button", selectedVoice() === option.id ? "on" : "");
      button.type = "button";
      button.textContent = option.id === "einstein" ? "Einstein" : "Mira";
      button.dataset.voiceId = option.id;
      button.setAttribute("aria-pressed", selectedVoice() === option.id ? "true" : "false");
      button.title = option.label;
      button.addEventListener("click", () => {
        if (selectedVoice() !== option.id) saveVoice(option.id);
      });
      segmented.appendChild(button);
    });
    preferences.appendChild(setRow(t("set.voice"), t("set.voiceSub"), segmented));

    const description = el("div", "notice");
    description.style.marginTop = ".75rem";
    description.innerHTML = '<span>' + svgIco("info", 17) + '</span><span>' +
      esc(t(selectedVoice() === "einstein" ? "set.voiceEinstein" : "set.voiceMira")) +
      "<br>" + esc(t("set.voicePreviewHint")) +
      "<br>" + esc(t("set.voiceDeviceHint")) + "</span>";
    preferences.appendChild(description);

    const previewRow = el("div", "setrow");
    const preview = el("button", "btn btn-soft btn-sm");
    preview.type = "button";
    preview.textContent = t("set.voicePreview");
    preview.addEventListener("click", () => {
      const voice = selectedVoice();
      const previewText = voice === "einstein"
        ? "Hello. I'm Einstein. Let's explore this together, one clear step at a time."
        : "Hello. I'm Mira. Let's make learning brighter, one curious question at a time.";
      if (toggleCurrentPlayback(preview)) return;
      startNativeSpeech(previewText, voice, previewRow, preview, "preview");
    });
    previewRow.appendChild(preview);
    preferences.appendChild(previewRow);
    host.appendChild(preferences);
  }

  // Add a dedicated Voice tab without changing the existing Settings layout or other tabs.
  const originalRenderSettings = renderSettings;
  renderSettings = function () {
    originalRenderSettings.apply(this, arguments);
    const nav = $("#setNav");
    if (nav) {
      const voiceTab = Array.from(nav.querySelectorAll("button"))
        .find(button => button.textContent === "set.voice");
      if (voiceTab) voiceTab.textContent = t("set.voice");
    }
    if (state.settingsTab === "voice") {
      const host = $("#setBody");
      if (host) {
        host.innerHTML = "";
        paintVoiceSettings(host);
      }
    }
  };

  const originalMsgNode = msgNode;
  msgNode = function (message) {
    const node = originalMsgNode(message);
    const bubble = node && node.querySelector ? node.querySelector(".bubble") : null;
    if (!bubble || !message || !speechText(message)) return node;

    const actions = document.createElement("div");
    actions.className = "em-message-actions";
    actions.setAttribute("aria-label", "Message actions");
    actions.appendChild(makeAction("copy", "Copy", "Copy this message", () => {
      copyToClipboard(speechText(message));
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

  const styles = document.createElement("style");
  styles.textContent = [
    ".em-message-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.25rem;margin-top:.65rem;padding-top:.45rem;border-top:1px solid var(--hair-soft)}",
    ".em-message-action{display:inline-flex;align-items:center;justify-content:center;gap:.32rem;min-height:1.8rem;padding:.22rem .45rem;border:1px solid transparent;border-radius:var(--r-pill);background:transparent;color:var(--ink-3);font:inherit;font-size:.74rem;font-weight:560;cursor:pointer;transition:color var(--dur) var(--ease),background var(--dur) var(--ease)}",
    ".em-message-action:hover:not(:disabled){color:var(--accent);background:var(--elev-2)}",
    ".em-message-action:focus-visible{outline:2px solid var(--accent);outline-offset:2px}",
    ".em-message-action:disabled{opacity:.45;cursor:wait}",
    ".em-message-action.em-audio-action{width:2rem;height:2rem;min-width:2rem;min-height:2rem;padding:0;border-radius:50%}",
    ".em-message-action.em-audio-action svg{width:18px;height:18px}"
  ].join("");
  document.head.appendChild(styles);
  window.addEventListener("storage", event => {
    if (event && event.key === VOICE_STORAGE_KEY) {
      stopCurrentAudio();
      if (state.settingsTab === "voice") renderSettings();
    }
  });
  window.addEventListener("pagehide", () => {
    stopCurrentAudio();
  }, { once: true });

  window.__EM_ASK_MESSAGE_VOICES__ = true;
})();
