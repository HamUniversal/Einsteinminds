(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.EMAskMath = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
  const SYMBOLS = {
    cdot: ["·", "mo"], times: ["×", "mo"], div: ["÷", "mo"], pm: ["±", "mo"], mp: ["∓", "mo"],
    le: ["≤", "mo"], leq: ["≤", "mo"], ge: ["≥", "mo"], geq: ["≥", "mo"], neq: ["≠", "mo"], ne: ["≠", "mo"],
    approx: ["≈", "mo"], equiv: ["≡", "mo"], to: ["→", "mo"], rightarrow: ["→", "mo"], leftarrow: ["←", "mo"],
    infty: ["∞", "mi"], pi: ["π", "mi"], theta: ["θ", "mi"], alpha: ["α", "mi"], beta: ["β", "mi"],
    gamma: ["γ", "mi"], delta: ["δ", "mi"], Delta: ["Δ", "mi"], lambda: ["λ", "mi"], mu: ["μ", "mi"],
    sigma: ["σ", "mi"], omega: ["ω", "mi"], Omega: ["Ω", "mi"], sum: ["∑", "mo"], int: ["∫", "mo"],
    partial: ["∂", "mi"], nabla: ["∇", "mi"], degree: ["°", "mo"], percent: ["%", "mo"]
  };
  function readGroup(source, state) {
    while (/\s/.test(source[state.index] || "")) state.index++;
    if (source[state.index] !== "{") return parseAtom(source, state);
    state.index++;
    const content = parseSequence(source, state, true);
    if (source[state.index] === "}") state.index++;
    return "<mrow>" + content + "</mrow>";
  }
  function readRawGroup(source, state) {
    while (/\s/.test(source[state.index] || "")) state.index++;
    if (source[state.index] !== "{") return "";
    state.index++;
    let depth = 1, value = "";
    while (state.index < source.length && depth > 0) {
      const ch = source[state.index++];
      if (ch === "{") { depth++; if (depth > 1) value += ch; }
      else if (ch === "}") { depth--; if (depth > 0) value += ch; }
      else value += ch;
    }
    return value;
  }
  function parseCommand(source, state) {
    state.index++;
    const start = state.index;
    while (/[A-Za-z]/.test(source[state.index] || "")) state.index++;
    if (start === state.index) {
      const escaped = source[state.index++] || "";
      if (escaped === "{") return "<mo>{</mo>";
      if (escaped === "}") return "<mo>}</mo>";
      if (escaped === "%") return "<mo>%</mo>";
      if (escaped === "_") return "<mo>_</mo>";
      if (escaped === "&") return "<mo>&amp;</mo>";
      return "<mo>" + esc(escaped) + "</mo>";
    }
    const command = source.slice(start, state.index);
    if (command === "frac" || command === "dfrac" || command === "tfrac") {
      return "<mfrac>" + readGroup(source, state) + readGroup(source, state) + "</mfrac>";
    }
    if (command === "sqrt") return "<msqrt>" + readGroup(source, state) + "</msqrt>";
    if (command === "boxed") return '<menclose notation="box">' + readGroup(source, state) + "</menclose>";
    if (command === "text" || command === "textrm" || command === "mathrm" || command === "operatorname") {
      return "<mtext>" + esc(readRawGroup(source, state)) + "</mtext>";
    }
    if (command === "left" || command === "right" || command === "displaystyle" || command === "textstyle") return "";
    if (command === "quad") return '<mspace width="1em"></mspace>';
    if (command === "qquad") return '<mspace width="2em"></mspace>';
    if (command === "enspace") return '<mspace width=".5em"></mspace>';
    if (command === "," || command === ";" || command === ":" || command === "!") {
      return command === "!" ? "" : '<mspace width=".25em"></mspace>';
    }
    const symbol = SYMBOLS[command];
    if (symbol) return "<" + symbol[1] + ">" + esc(symbol[0]) + "</" + symbol[1] + ">";
    return "<mi>" + esc(command) + "</mi>";
  }
  function parseAtom(source, state) {
    const ch = source[state.index];
    if (!ch) return "";
    if (ch === "{") return readGroup(source, state);
    if (ch === "\\") return parseCommand(source, state);
    if (/[0-9]/.test(ch)) {
      const start = state.index++;
      while (/[0-9.]/.test(source[state.index] || "")) state.index++;
      return "<mn>" + esc(source.slice(start, state.index)) + "</mn>";
    }
    if (/[A-Za-z]/.test(ch)) {
      const start = state.index++;
      while (/[A-Za-z]/.test(source[state.index] || "")) state.index++;
      return "<mi>" + esc(source.slice(start, state.index)) + "</mi>";
    }
    state.index++;
    if (/\s/.test(ch)) return "";
    if ("+-=<>|".includes(ch)) return "<mo>" + esc(ch) + "</mo>";
    if ("()[],".includes(ch)) return '<mo stretchy="false">' + esc(ch) + "</mo>";
    return "<mo>" + esc(ch) + "</mo>";
  }
  function parseSequence(source, state, stopAtBrace) {
    const nodes = [];
    while (state.index < source.length) {
      if (source[state.index] === "}" && stopAtBrace) break;
      if (source[state.index] === "}") { state.index++; continue; }
      let base = parseAtom(source, state);
      if (!base) continue;
      let sub = null, sup = null;
      while (source[state.index] === "^" || source[state.index] === "_") {
        const marker = source[state.index++];
        const argument = readGroup(source, state);
        if (marker === "^") sup = argument; else sub = argument;
      }
      if (sub && sup) base = "<msubsup>" + base + sub + sup + "</msubsup>";
      else if (sub) base = "<msub>" + base + sub + "</msub>";
      else if (sup) base = "<msup>" + base + sup + "</msup>";
      nodes.push(base);
    }
    return nodes.join("");
  }
  function parseTex(source) {
    return "<mrow>" + parseSequence(String(source || ""), { index: 0 }, false) + "</mrow>";
  }
  function splitTopLevel(source, separator) {
    const parts = [];
    let depth = 0, current = "";
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === "\\" && source[i + 1] === "\\") {
        if (separator === "row" && depth === 0) { parts.push(current); current = ""; i++; continue; }
        current += ch + source[++i]; continue;
      }
      if (ch === "\\") { current += ch + (source[++i] || ""); continue; }
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
      if (ch === "&" && separator === "cell" && depth === 0) { parts.push(current); current = ""; continue; }
      current += ch;
    }
    parts.push(current);
    return parts;
  }
  function renderMathTable(rows, tex) {
    const columns = Math.max(1, ...rows.map(row => row.length));
    const align = Array.from({ length: columns }, (_, index) => index % 2 === 0 ? "right" : "left").join(" ");
    const body = rows.map(row => {
      const cells = row.slice();
      while (cells.length < columns) cells.push("");
      return "<mtr>" + cells.map(cell => "<mtd><mrow>" + parseTex(cell) + "</mrow></mtd>").join("") + "</mtr>";
    }).join("");
    return '<div class="ask-math-display"><math display="block" xmlns="http://www.w3.org/1998/Math/MathML" aria-label="' +
      esc(tex) + '"><mtable columnalign="' + align + '" columnspacing=".35em" rowspacing=".5em">' + body + "</mtable></math></div>";
  }
  function renderInline(tex) {
    const clean = String(tex || "").trim();
    if (!clean || clean.length > 4000) return esc(tex);
    return '<math class="ask-math-inline" xmlns="http://www.w3.org/1998/Math/MathML" aria-label="' +
      esc(clean) + '">' + parseTex(clean) + "</math>";
  }
  function renderDisplay(tex) {
    const clean = String(tex || "").trim().replace(/\\displaystyle\b/g, "").trim();
    if (!clean || clean.length > 8000) return '<div class="ask-math-fallback">' + esc(tex) + "</div>";
    const aligned = clean.match(/\\begin\{aligned\*?\}([\s\S]*?)\\end\{aligned\*?\}/);
    if (aligned) {
      const rows = splitTopLevel(aligned[1].trim(), "row").map(row =>
        splitTopLevel(row, "cell").map(cell => cell.trim()));
      return renderMathTable(rows, clean);
    }
    const lines = splitTopLevel(clean, "row").map(line => line.trim()).filter(Boolean);
    if (lines.length > 1) return renderMathTable(lines.map(line => [line]), clean);
    return '<div class="ask-math-display"><math display="block" xmlns="http://www.w3.org/1998/Math/MathML" aria-label="' +
      esc(clean) + '">' + parseTex(clean) + "</math></div>";
  }
  return { renderInline, renderDisplay, parseTex };
});
