import {
  ensureExplicitEmotionAcknowledgement,
} from "./tutor-interaction.mjs";

Deno.test("acknowledges explicitly stated frustration before the teaching response", () => {
  const prompt = "I'm still frustrated. Why does the denominator stay 4?";
  const reply = "Because the denominator tells us how many equal parts there are.\\n\\nWhat does the 4 represent?";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (!result.startsWith("I hear you—this is frustrating.")) {
    throw new Error("The acknowledgement must appear before the explanation.");
  }
  if (!result.endsWith("What does the 4 represent?")) {
    throw new Error("The original single check question must remain unchanged at the end.");
  }
});

Deno.test("does not duplicate an acknowledgement already present in the first sentence", () => {
  const prompt = "I'm frustrated by this problem.";
  const reply = "I hear you—this is frustrating. Let's try a smaller example.\\n\\nWhat is one quarter?";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (result !== reply) throw new Error("An existing acknowledgement must not be duplicated.");
});

Deno.test("acknowledges explicit confusion using a different explanation cue", () => {
  const prompt = "I'm still confused and don't understand this part.";
  const reply = "The denominator names the equal-sized parts of one whole.\\n\\nWhat does the denominator count?";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (!result.startsWith("I hear you—this part is confusing.")) {
    throw new Error("Explicit confusion should be acknowledged.");
  }
});

Deno.test("does not infer a learner emotion from a third-person example", () => {
  const prompt = "Explain why the character says, 'I'm frustrated,' in this story.";
  const reply = "The character is expressing frustration about the situation.";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (result !== reply) throw new Error("Quoted third-person material must not trigger a learner acknowledgement.");
});

Deno.test("leaves ordinary prompts and responses unchanged", () => {
  const prompt = "Why does the denominator stay 4?";
  const reply = "The denominator tells us the number of equal parts.";
  const result = ensureExplicitEmotionAcknowledgement(prompt, reply);
  if (result !== reply) throw new Error("Ordinary prompts must remain unchanged.");
});
