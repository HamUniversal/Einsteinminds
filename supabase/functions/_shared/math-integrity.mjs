function normalizeOperand(value) {
  const token = String(value).replace(/\\s+/g, "");
  const fraction = token.match(/^(-?\\d+)\\/(\\d+)$/);
  if (fraction) {
    let numerator = BigInt(fraction[1]);
    let denominator = BigInt(fraction[2]);
    if (denominator === 0n) return token;
    if (denominator < 0n) { numerator = -numerator; denominator = -denominator; }
    const gcd = (a, b) => b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b);
    const divisor = gcd(numerator, denominator) || 1n;
    return (numerator / divisor).toString() + "/" + (denominator / divisor).toString();
  }
  if (/^-?\\d+(?:\\.\\d+)?$/.test(token)) {
    const numeric = Number(token);
    return Number.isFinite(numeric) ? String(numeric) : token;
  }
  return token;
}

function firstSubtraction(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const normalized = text.replace(/\\\\(?:t?frac)\\s*\\{\\s*(-?\\d+)\\s*\\}\\s*\\{\\s*(\\d+)\\s*\\}/g, "$1/$2");
  const number = String.raw`(?:-?\\d+\\s*\\/\\s*\\d+|-?\\d+(?:\\.\\d+)?)`;
  const patterns = [
    { regex: new RegExp(String.raw`\\bsubtract(?:ing)?\\s+(${number})\\s+from\\s+(${number})`, "i"), reverse: true },
    { regex: new RegExp(String.raw`\\b(?:take|taking)\\s+(${number})\\s+away\\s+from\\s+(${number})`, "i"), reverse: true },
    { regex: new RegExp(String.raw`(${number})\\s*(?:−|-|–)\\s*(${number})`, "i"), reverse: false },
    { regex: new RegExp(String.raw`(${number})\\s+minus\\s+(${number})`, "i"), reverse: false }
  ];
  const matches = patterns.map(({regex, reverse}) => {
    const match = regex.exec(normalized);
    if (!match) return null;
    const operands = reverse ? [match[2], match[1]] : [match[1], match[2]];
    return { index: match.index, pair: operands.map(normalizeOperand) };
  }).filter(Boolean).sort((a, b) => a.index - b.index);
  return matches[0]?.pair || null;
}

export function hasConsistentSubtractionDirection(prompt, reply, priorUserMessages = []) {
  const current = firstSubtraction(prompt);
  let expected = current;
  if (!expected && Array.isArray(priorUserMessages)) {
    for (let index = priorUserMessages.length - 1; index >= 0 && !expected; index--) {
      expected = firstSubtraction(priorUserMessages[index]);
    }
  }
  const actual = firstSubtraction(reply);
  if (!expected || !actual) return true;
  return expected[0] === actual[0] && expected[1] === actual[1];
}
