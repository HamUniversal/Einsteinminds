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
