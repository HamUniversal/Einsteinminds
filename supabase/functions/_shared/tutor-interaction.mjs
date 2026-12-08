const EXPLICIT_EMOTION_ACKNOWLEDGEMENTS = [
  {
    pattern: /^\s*(?:(?:but|and|also|honestly|actually)\s+)?(?:i(?:'m|’m| am)(?:\s+(?:still|really|so))?\s+frustrated|i(?:'m|’m| am)\s+getting\s+frustrated|i\s+feel\s+frustrated|this\s+is\s+frustrating)\b/i,
    cue: /\bfrustrat(?:ed|ing)\b/i,
    acknowledgement: "I hear you—this is frustrating. Let's make the next step smaller.",
  },
  {
    pattern: /^\s*(?:(?:but|and|also|honestly|actually)\s+)?(?:i(?:'m|’m| am)(?:\s+(?:still|really))?\s+confused|i\s+don't understand|i\s+do not understand|i(?:'m|’m| am)\s+lost)\b/i,
    cue: /\bconfus(?:ed|ing)|don't understand|do not understand|lost\b/i,
    acknowledgement: "I hear you—this part is confusing. Let me explain it a different way.",
  },
  {
    pattern: /^\s*(?:(?:but|and|also|honestly|actually)\s+)?i(?:'m|’m| am)(?:\s+really)?\s+(?:worried|anxious|nervous|scared)\b/i,
    cue: /\bworried|anxious|nervous|scared\b/i,
    acknowledgement: "I hear that you're worried. Let's work through this carefully, one step at a time.",
  },
  {
    pattern: /^\s*(?:(?:but|and|also|honestly|actually)\s+)?(?:i(?:'m|’m| am)(?:\s+really)?\s+overwhelmed|i\s+can't\s+cope|i\s+cannot\s+cope)\b/i,
    cue: /\boverwhelmed|can't cope|cannot cope\b/i,
    acknowledgement: "That sounds overwhelming. Let's break this into one manageable step.",
  },
  {
    pattern: /^\s*(?:(?:but|and|also|honestly|actually)\s+)?i(?:'m|’m| am)(?:\s+really)?\s+(?:sad|upset|disappointed|embarrassed)\b/i,
    cue: /\bsad|upset|disappointed|embarrassed\b/i,
    acknowledgement: "I'm sorry this feels difficult. We can take it one step at a time.",
  },
];

const ACKNOWLEDGEMENT_OPENERS = /^(?:i hear you\b|that sounds\b|it sounds like\b|i understand that\b|i can see that\b|i'm sorry\b|i’m sorry\b|it makes sense that\b)/i;

function firstLearnerFacingSentence(reply) {
  const clean = String(reply || "").trim().replace(/^(?:#{1,6}\s+|>\s*)/, "");
  if (!clean) return "";
  const end = clean.search(/[.!?](?:\s|$)/);
  return (end >= 0 ? clean.slice(0, end + 1) : clean.slice(0, 280)).trim();
}

/**
 * A request-local output guard for explicitly stated learner emotions.
 * It does not infer or persist mood; it only ensures an unacknowledged
 * first-person emotion in the current prompt is met with a brief response.
 */
export function ensureExplicitEmotionAcknowledgement(prompt, reply) {
  if (typeof prompt !== "string" || typeof reply !== "string" || !reply.trim()) return reply;
  const firstPromptSentence = prompt.split(/(?<=[.!?])\s+|\r?\n/)[0] || prompt;
  const signal = EXPLICIT_EMOTION_ACKNOWLEDGEMENTS.find(item => item.pattern.test(firstPromptSentence));
  if (!signal) return reply;

  const firstSentence = firstLearnerFacingSentence(reply);
  if (signal.cue.test(firstSentence) || ACKNOWLEDGEMENT_OPENERS.test(firstSentence)) return reply;

  return signal.acknowledgement + "\n\n" + reply.trimStart();
}


/**
 * Resolves only explicit learner requests about how they want this Tutor turn
 * handled. It is request-local: it does not create a learning-style profile.
 */
export function resolveTutorResponseStyle(prompt) {
  if (typeof prompt !== "string" || !prompt.trim()) return "adaptive";
  const value = prompt.slice(-6000).normalize("NFKC").toLowerCase();
  const includesAny = (phrases) => phrases.some((phrase) => value.includes(phrase));

  const guidedPractice = /\b(?:quiz me|test me|ask me (?:one|a) question|one question at a time|practice with me|let me try|don't just give me (?:the )?answer|do not just give me (?:the )?answer|don't tell me (?:the )?answer|do not tell me (?:the )?answer|keep the answer hidden|hide the answer|give me a hint|hint only|guide me through|help me work it out|socratic|teach me interactively|ponme a prueba|quiero practicar|déjame intentarlo|no me des la respuesta|hazme preguntas|interroge-moi|fais-moi pratiquer|laisse-moi essayer|ne me donne pas la réponse|frag mich ab|lass mich versuchen|gib mir nicht die antwort|quero praticar|deixe-me tentar|não me dê a resposta|fammi domande|voglio esercitarmi|lasciami provare|non dirmi la risposta)\b/i.test(value)
    || includesAny([
      "只问我一个问题", "让我先试试", "不要告诉我答案",
      "проверь меня", "задай мне один вопрос", "не говори ответ", "дай мне попробовать",
      "beni test et", "tek tek sor", "cevabı söyleme", "önce ben deneyeyim",
      "اختبرني", "اسألني سؤالاً واحداً", "لا تخبرني بالإجابة", "دعني أحاول",
      "クイズを出して", "一問ずつ", "答えを言わないで", "先に試したい",
      "퀴즈를 내줘", "한 번에 한 문제씩", "답을 알려주지 마", "내가 먼저 풀어볼게",
      "मेरा टेस्ट लो", "एक-एक सवाल पूछो", "उत्तर मत बताओ", "मुझे कोशिश करने दो",
      "nijaribu", "niulize swali moja", "usiniambie jibu", "nipime"
    ]);
  if (guidedPractice) return "guided_practice";

  const workedSolution = /\b(?:step[- ]by[- ]step|full walkthrough|complete walkthrough|full solution|complete solution|worked solution|show all (?:the )?steps|show your work|explain all (?:the )?steps|walk me through|solve (?:it|this) (?:fully|completely)|solution complète|résolution complète|vollständige lösung|schritt für schritt|soluzione completa|passo dopo passo)\b/i.test(value)
    || includesAny([
      "resuelve", "soluciona", "paso a paso",
      "只看完整步骤", "完整步骤", "逐步解答", "完整解答",
      "пошаговое решение", "покажи все шаги", "полное решение",
      "adım adım çöz", "tam çözüm", "bütün adımları göster",
      "خطوة بخطوة", "الحل الكامل", "اشرح كل الخطوات",
      "ステップごとに解いて", "完全な解答", "すべての手順",
      "단계별 풀이", "전체 풀이", "모든 단계 보여줘",
      "चरण-दर-चरण हल", "पूरा समाधान", "सभी चरण दिखाओ",
      "suluhisho hatua kwa hatua", "onyesha hatua zote", "suluhisho kamili"
    ]);
  if (workedSolution) return "worked_solution";

  const directAnswer = /\b(?:just (?:give|tell) me (?:the )?(?:answer|result)|just (?:the )?(?:answer|result)|(?:give|show|tell) me (?:the )?(?:answer|result)|what(?:'s| is) (?:the )?(?:answer|result)|only (?:the )?(?:answer|result)|(?:answer|result) only|no explanation|without (?:an )?explanation|don't ask (?:me )?(?:any )?(?:more )?questions|do not ask (?:me )?(?:any )?(?:more )?questions|stop asking questions|no quiz|without a quiz|what (?:is|was) the final answer|solo la respuesta|dame solo la respuesta|sin explicación|no me hagas preguntas|juste la réponse|réponse seulement|sans explication|ne me pose pas de questions|nur die antwort|ohne erklärung|keine fragen|somente a resposta|apenas a resposta|sem explicação|não faça perguntas|solo la risposta|senza spiegazione|non farmi domande)\b/i.test(value)
    || includesAny([
      "只要答案", "直接给我答案", "不要解释", "不要再问问题",
      "dame la respuesta", "dime la respuesta", "donne-moi la réponse", "gib mir die antwort", "dammi la risposta", "me dê a resposta", "dê-me a resposta", "give me the final answer", "show me the final answer", "tell me the final answer",
      "только ответ", "дай ответ", "без объяснений", "ответ без объяснения",
      "sadece cevap", "cevabı ver", "açıklama yapma",
      "الإجابة فقط", "أعطني الإجابة", "بدون شرح",
      "答えだけ", "答えを教えて", "説明なし",
      "답만", "정답만", "답을 알려줘", "설명 없이",
      "सिर्फ उत्तर", "मुझे उत्तर बताओ", "बिना समझाए",
      "jibu tu", "nipe jibu", "bila maelezo"
    ]);
  if (directAnswer) return "direct_answer";

  return "adaptive";
}
