const assert = require("node:assert/strict");
const math = require("../ask-math-renderer.js");

const inline = math.renderInline("\\frac{31}{40}");
assert.match(inline, /<math class="ask-math-inline"/);
assert.match(inline, /<mfrac>/);
assert.match(inline, /<mn>31<\/mn>/);
assert.match(inline, /<mn>40<\/mn>/);

const display = math.renderDisplay("\\frac{31}{40}-\\frac{1}{6}=\\frac{73}{120}");
assert.match(display, /class="ask-math-display"/);
assert.equal((display.match(/<mfrac>/g) || []).length, 3);
assert.doesNotMatch(display, /\\frac/);

const aligned = math.renderDisplay("\\begin{aligned}\\frac{31}{40}-\\frac{1}{6}&=\\frac{93}{120}-\\frac{20}{120}\\\\&=\\boxed{\\frac{73}{120}}\\end{aligned}");
assert.match(aligned, /<mtable columnalign="right left"/);
assert.match(aligned, /<menclose notation="box">/);
assert.equal((aligned.match(/<mtr>/g) || []).length, 2);
assert.equal((aligned.match(/<mfrac>/g) || []).length, 5);

const superscript = math.renderInline("x^2+y_1");
assert.match(superscript, /<msup>/);
assert.match(superscript, /<msub>/);

const escaped = math.renderInline("\\text{<script>alert(1)</script>}");
assert.doesNotMatch(escaped, /<script>/);
assert.match(escaped, /&lt;script&gt;/);

const fallback = math.renderDisplay("x".repeat(8001));
assert.match(fallback, /ask-math-fallback/);
console.log("Ask Tutor math renderer: inline, fractions, aligned equations, scripts, boxed answers and HTML escaping passed.");
