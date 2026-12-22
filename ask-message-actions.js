/* Einstein Minds — Ask message tools and voice preferences.
   Loads after the main app and reuses its authenticated Supabase client and settings surface. */
(function () {
  "use strict";

  if (window.__EM_ASK_MESSAGE_VOICES__) return;
  if (typeof msgNode !== "function" || typeof emGetSupabase !== "function") return;

  const VOICE_STORAGE_KEY = "emAskVoicePreference.v1";
  const VOICES = {
    einstein: { speaker: "zeus" },
    mira: { speaker: "pandora" }
  };
  // Allow longer assistant answers to finish TTS; remains below Supabase's 150s request idle ceiling.
  const SPEECH_REQUEST_TIMEOUT_MS = 100_000;
  const MAX_SPEECH_CHUNK_CHARS = 1800;
  const MAX_CACHE_ITEMS = 8;
  const speechCache = new Map();
  let activeSpeechRequest = null;
  let speechRequestSerial = 0;
  let activeAudio = null;
  let activeAudioUrl = "";
  let activeNativePlayback = null;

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
    "Playback uses your device's built-in voice at no charge. Available accents and voice styles vary by device.",
    "La reproducción usa la voz integrada de tu dispositivo sin costo. Los acentos y estilos varían según el dispositivo.",
    "La lecture utilise gratuitement la voix intégrée de votre appareil. Les accents et styles varient selon l'appareil.",
    "Die Wiedergabe nutzt kostenlos die integrierte Stimme Ihres Geräts. Akzent und Stimmstil hängen vom Gerät ab.",
    "La riproduzione usa gratuitamente la voce integrata del dispositivo. Accenti e stili variano in base al dispositivo.",
    "A reprodução usa gratuitamente a voz integrada do dispositivo. Sotaques e estilos variam conforme o dispositivo.",
    "Воспроизведение бесплатно использует встроенный голос устройства. Акценты и тембр зависят от устройства.",
    "Oynatma, cihazınızın yerleşik sesini ücretsiz kullanır. Aksanlar ve ses stilleri cihaza göre değişir.",
    "يستخدم التشغيل صوت جهازك المدمج مجانًا. تختلف اللهجات وأنماط الصوت حسب الجهاز.",
    "播放时免费使用设备内置语音。可用口音和声音风格因设备而异。",
    "再生には端末内蔵の音声を無料で使用します。アクセントや声の種類は端末によって異なります。",
    "기기에 내장된 음성을 무료로 사용합니다. 억양과 음성 스타일은 기기에 따라 다릅니다.",
    "प्लेबैक आपके डिवाइस की अंतर्निहित आवाज़ का मुफ़्त उपयोग करता है। उच्चारण और आवाज़ की शैली डिवाइस पर निर्भर करती है。",
    "Uchezaji hutumia sauti iliyojengewa ndani ya kifaa chako bila malipo. Lafudhi na mitindo hutofautiana kulingana na kifaa."
  ];

  if (Array.isArray(SET_TABS) && !SET_TABS.includes("voice")) SET_TABS.push("voice");

  function selectedVoice() {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY) === "mira" ? "mira" : "einstein";
    } catch (_) {
      return "einstein";
    }
  }

  function saveVoice(value) {
    const safeValue = value === "mira" ? "mira" : "einstein";
    try { localStorage.setItem(VOICE_STORAGE_KEY, safeValue); } catch (_) {}
    stopCurrentAudio();
    renderSettings();
  }

  function nativeSpeechAvailable() {
    return typeof window.speechSynthesis !== "undefined" &&
      typeof window.SpeechSynthesisUtterance === "function";
  }

  function chooseDeviceVoice(voiceId) {
    if (!nativeSpeechAvailable()) return null;
    let voices = [];
    try { voices = window.speechSynthesis.getVoices() || []; } catch (_) {}
    if (!voices.length) return null;

    const targetLocale = voiceId === "mira" ? "en-gb" : "en-us";
    const maleNames = /\\b(alex|daniel|fred|bruce|david|james|oliver|arthur|guy|tom|lee|aaron)\\b/i;
    const femaleNames = /\\b(samantha|victoria|serena|moira|kate|olivia|ava|tessa|allison|susan|female)\\b/i;
    const ranked = voices.map((voice, index) => {
      const language = String(voice.lang || "").toLowerCase().replace("_", "-");
      const name = String(voice.name || "");
      let score = language === targetLocale ? 100 : language.startsWith("en-") || language === "en" ? 65 : -100;
      if (voiceId === "einstein") {
        if (maleNames.test(name)) score += 18;
        if (femaleNames.test(name)) score -= 8;
      } else {
        if (femaleNames.test(name)) score += 18;
        if (maleNames.test(name)) score -= 8;
      }
      if (voice.default) score += 2;
      return { voice, score, index };
    }).sort((a, b) => b.score - a.score || a.index - b.index);
    return ranked.length && ranked[0].score >= 0 ? ranked[0].voice : null;
  }

  function speechText(message) {
    if (!message) return "";
    if (message.role === "user") {
      return String(askCleanDisplayText(message.text) || "").trim();
    }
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
      speechCache.delete(speechCache.keys().next().value);
    }
  }

  function stopCurrentAudio() {
    if (activeNativePlayback) {
      const playback = activeNativePlayback;
      activeNativePlayback = null;
      try { window.speechSynthesis.cancel(); } catch (_) {}
      if (playback.status) playback.status.textContent = "Playback stopped.";
      if (playback.pauseButton) playback.pauseButton.disabled = true;
      if (playback.stopButton) playback.stopButton.disabled = true;
    }
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.removeAttribute("src");
        activeAudio.load();
      } catch (_) {}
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

  function resetButton(button) {
    if (!button) return;
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }

  function cancelPendingSpeech() {
    if (!activeSpeechRequest) return;
    const pending = activeSpeechRequest;
    activeSpeechRequest = null;
    try { pending.controller.abort(); } catch (_) {}
    resetButton(pending.button);
  }

  function withDeadline(promise, milliseconds, controller, message) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(message));
      }, milliseconds);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  function parseInvokeError(error) {
    return (async () => {
      let message = error && error.message
        ? error.message
        : "Speech generation is temporarily unavailable.";
      try {
        const response = error && error.context;
        const payload = response && typeof response.clone === "function"
          ? await response.clone().json()
          : null;
        if (payload && typeof payload.error === "string") message = payload.error;
      } catch (_) {}
      return message;
    })();
  }

  function splitSpeechText(value) {
    const maxChars = MAX_SPEECH_CHUNK_CHARS;
    let remaining = String(value || "").trim();
    const chunks = [];
    const sentenceBoundary = /[.!?。！？]["'’”)]*(?:\s+|$)|\n{1,2}/g;

    while (remaining.length > maxChars) {
      let cut = 0;
      let match;
      sentenceBoundary.lastIndex = 0;
      while ((match = sentenceBoundary.exec(remaining)) !== null) {
        const end = match.index + match[0].length;
        if (end > maxChars) break;
        cut = end;
      }
      if (!cut || cut < Math.floor(maxChars * 0.5)) {
        const space = remaining.lastIndexOf(" ", maxChars);
        cut = space > Math.floor(maxChars * 0.5) ? space : maxChars;
      }
      if (cut > 0 && cut < remaining.length) {
        const previous = remaining.charCodeAt(cut - 1);
        const next = remaining.charCodeAt(cut);
        if (previous >= 0xD800 && previous <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) cut--;
      }
      const part = remaining.slice(0, cut).trim();
      if (part) chunks.push(part);
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) chunks.push(remaining);
    return chunks;
  }

  async function requestSpeechBlobs(text, voice, button) {
    const key = cacheKey(voice, text);
    const cached = speechCache.get(key);
    if (cached) return Array.isArray(cached) ? cached : [cached];

    const parts = splitSpeechText(text);
    if (!parts.length) return null;

    // A later click cancels an older stalled call rather than leaving the controls locked.
    cancelPendingSpeech();
    const requestId = ++speechRequestSerial;
    const controller = new AbortController();
    activeSpeechRequest = { id: requestId, controller, button };
    if (button) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }

    try {
      const client = await withDeadline(
        emGetSupabase(),
        12_000,
        controller,
        "The secure account connection is taking too long. Please try again."
      );
      const audioParts = [];
      for (let index = 0; index < parts.length; index++) {
        const result = await withDeadline(
          client.functions.invoke("ask-voice", {
            body: { text: parts[index], voice },
            signal: controller.signal
          }),
          SPEECH_REQUEST_TIMEOUT_MS,
          controller,
          "Voice generation timed out while preparing part " + (index + 1) + " of " + parts.length + ". Please try again."
        );

        if (result.error) throw new Error(await parseInvokeError(result.error));

        let blob;
        if (result.data instanceof Blob) {
          blob = new Blob([result.data], { type: "audio/mpeg" });
        } else if (result.data instanceof ArrayBuffer || ArrayBuffer.isView(result.data)) {
          blob = new Blob([result.data], { type: "audio/mpeg" });
        } else {
          throw new Error("The voice service returned an unreadable audio file.");
        }
        if (!blob.size) throw new Error("The voice service returned an empty audio file.");
        audioParts.push(blob);
      }

      cacheAudio(key, audioParts);
      return audioParts;
    } catch (error) {
      if (requestId === speechRequestSerial) {
        const message = error && error.message
          ? error.message
          : "Speech generation is temporarily unavailable. Please try again.";
        showToast(message, "info");
      }
      return null;
    } finally {
      if (activeSpeechRequest && activeSpeechRequest.id === requestId) {
        resetButton(activeSpeechRequest.button);
        activeSpeechRequest = null;
      } else {
        resetButton(button);
      }
    }
  }

  async function attachAndPlay(blobs, mountNode, playerClass, label) {
    const tracks = Array.isArray(blobs) ? blobs.filter(blob => blob && blob.size) : [blobs];
    if (!tracks.length || !mountNode || !mountNode.isConnected) return;
    stopCurrentAudio();
    const oldPlayer = mountNode.querySelector("." + playerClass);
    if (oldPlayer) oldPlayer.remove();

    const wrapper = document.createElement("div");
    wrapper.className = playerClass;
    wrapper.setAttribute("aria-label", label + " audio player");

    let currentPart = 0;
    let partLabel = null;
    if (tracks.length > 1) {
      partLabel = document.createElement("span");
      partLabel.className = "em-message-player-part";
      partLabel.style.display = "block";
      partLabel.style.fontSize = ".75rem";
      partLabel.style.opacity = ".72";
      partLabel.style.marginBottom = ".25rem";
      wrapper.appendChild(partLabel);
    }

    const player = document.createElement("audio");
    player.controls = true;
    player.preload = "metadata";
    player.setAttribute("aria-label", label + " audio");
    wrapper.appendChild(player);
    mountNode.appendChild(wrapper);
    activeAudio = player;

    function loadPart(index) {
      if (activeAudioUrl) {
        try { URL.revokeObjectURL(activeAudioUrl); } catch (_) {}
      }
      currentPart = index;
      activeAudioUrl = URL.createObjectURL(tracks[index]);
      player.src = activeAudioUrl;
      if (partLabel) partLabel.textContent = "Part " + (index + 1) + " of " + tracks.length;
      player.load();
    }

    player.addEventListener("ended", () => {
      const nextPart = currentPart + 1;
      if (nextPart >= tracks.length) return;
      loadPart(nextPart);
      player.play().catch(() => {
        showToast("The next audio part is ready. Press Play to continue.", "info");
      });
    });

    player.addEventListener("error", () => {
      if (activeAudio === player) activeAudio = null;
      showToast("This audio could not be decoded by the browser. Please try again.", "info");
    }, { once: true });

    loadPart(0);
    try {
      await player.play();
    } catch (_) {
      showToast("Your audio is ready. Press Play in the audio player to hear it.", "info");
    }
    wrapper.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function attachAndSpeak(text, voiceId, mountNode, playerClass, label) {
    if (!nativeSpeechAvailable() || !mountNode || !mountNode.isConnected) return false;
    const parts = splitSpeechText(text);
    if (!parts.length) return false;

    stopCurrentAudio();
    const oldPlayer = mountNode.querySelector("." + playerClass);
    if (oldPlayer) oldPlayer.remove();

    const wrapper = document.createElement("div");
    wrapper.className = playerClass + " em-device-speech";
    wrapper.setAttribute("aria-label", label + " device speech controls");

    const status = document.createElement("span");
    status.className = "em-device-speech-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = "Using your device's built-in voice.";
    wrapper.appendChild(status);

    const controls = document.createElement("div");
    controls.className = "em-device-speech-controls";
    const pauseButton = document.createElement("button");
    pauseButton.type = "button";
    pauseButton.className = "btn btn-soft btn-sm";
    pauseButton.textContent = "Pause";
    pauseButton.setAttribute("aria-label", "Pause device speech");
    const stopButton = document.createElement("button");
    stopButton.type = "button";
    stopButton.className = "btn btn-soft btn-sm";
    stopButton.textContent = "Stop";
    stopButton.setAttribute("aria-label", "Stop device speech");
    controls.append(pauseButton, stopButton);
    wrapper.appendChild(controls);
    mountNode.appendChild(wrapper);

    const playback = { wrapper, status, pauseButton, stopButton, index: 0 };
    activeNativePlayback = playback;

    pauseButton.addEventListener("click", () => {
      if (activeNativePlayback !== playback) return;
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
          pauseButton.textContent = "Pause";
          pauseButton.setAttribute("aria-label", "Pause device speech");
          status.textContent = "Playing with your device's built-in voice.";
        } else {
          window.speechSynthesis.pause();
          pauseButton.textContent = "Resume";
          pauseButton.setAttribute("aria-label", "Resume device speech");
          status.textContent = "Speech paused.";
        }
      } catch (_) {}
    });

    stopButton.addEventListener("click", () => {
      if (activeNativePlayback !== playback) return;
      activeNativePlayback = null;
      try { window.speechSynthesis.cancel(); } catch (_) {}
      status.textContent = "Playback stopped.";
      pauseButton.disabled = true;
      stopButton.disabled = true;
    });

    function speakPart(index) {
      if (activeNativePlayback !== playback) return;
      if (index >= parts.length) {
        status.textContent = "Finished using your device's built-in voice.";
        pauseButton.disabled = true;
        stopButton.disabled = true;
        activeNativePlayback = null;
        return;
      }

      playback.index = index;
      const utterance = new window.SpeechSynthesisUtterance(parts[index]);
      const selectedDeviceVoice = chooseDeviceVoice(voiceId);
      utterance.lang = selectedDeviceVoice && selectedDeviceVoice.lang
        ? selectedDeviceVoice.lang
        : (voiceId === "mira" ? "en-GB" : "en-US");
      if (selectedDeviceVoice) utterance.voice = selectedDeviceVoice;
      utterance.rate = 0.97;
      utterance.pitch = voiceId === "mira" ? 1.03 : 0.91;
      status.textContent = "Playing with your device's built-in voice · " +
        (voiceId === "mira" ? "Mira" : "Einstein") +
        (parts.length > 1 ? " · Part " + (index + 1) + " of " + parts.length : "");
      pauseButton.disabled = false;
      stopButton.disabled = false;

      utterance.onend = () => {
        if (activeNativePlayback === playback) speakPart(index + 1);
      };
      utterance.onerror = (event) => {
        if (activeNativePlayback !== playback || event.error === "canceled" || event.error === "interrupted") return;
        activeNativePlayback = null;
        status.textContent = "Your device could not play this voice. Try another browser or device.";
        pauseButton.disabled = true;
        stopButton.disabled = true;
      };
      try {
        window.speechSynthesis.speak(utterance);
      } catch (_) {
        activeNativePlayback = null;
        status.textContent = "Built-in speech is unavailable on this device.";
        pauseButton.disabled = true;
        stopButton.disabled = true;
      }
    }

    speakPart(0);
    wrapper.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return true;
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
    if (nativeSpeechAvailable() && attachAndSpeak(text, voice, messageBubble, "em-message-player", "Einstein response")) {
      return;
    }
    const blobs = await requestSpeechBlobs(text, voice, button);
    if (!blobs || !messageBubble.isConnected) return;
    await attachAndPlay(blobs, messageBubble, "em-message-player", "Einstein response");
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
    button.type = "button";
    button.className = "em-message-action";
    button.title = title;
    button.setAttribute("aria-label", title || label);
    button.innerHTML = svgIco(icon, 14) + "<span>" + label + "</span>";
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
      button.setAttribute("aria-pressed", selectedVoice() === option.id ? "true" : "false");
      button.title = option.label;
      button.addEventListener("click", () => saveVoice(option.id));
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
    preview.addEventListener("click", async () => {
      const voice = selectedVoice();
      const previewText = voice === "einstein"
        ? "Hello. I'm Einstein. Let's explore this together, one clear step at a time."
        : "Hello. I'm Mira. Let's make learning brighter, one curious question at a time.";
      if (nativeSpeechAvailable() && attachAndSpeak(previewText, voice, previewRow, "em-settings-preview-player", "Voice preview")) {
        return;
      }
      const blobs = await requestSpeechBlobs(previewText, voice, preview);
      if (!blobs) return;
      await attachAndPlay(blobs, previewRow, "em-settings-preview-player", "Voice preview");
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
    ".em-message-player,.em-settings-preview-player{width:min(100%,27rem);margin-top:.55rem}",
    ".em-message-player audio,.em-settings-preview-player audio{display:block;width:100%;height:2.55rem}",
    ".em-device-speech{display:flex;flex-direction:column;gap:.45rem;padding:.55rem .7rem;border:1px solid var(--hair-soft);border-radius:var(--r-card);background:var(--elev-1)}",
    ".em-device-speech-status{font-size:.78rem;color:var(--ink-2)}",
    ".em-device-speech-controls{display:flex;gap:.4rem;flex-wrap:wrap}"
  ].join("");
  document.head.appendChild(styles);
  window.addEventListener("pagehide", () => {
    cancelPendingSpeech();
    stopCurrentAudio();
  }, { once: true });

  window.__EM_ASK_MESSAGE_VOICES__ = true;
})();
