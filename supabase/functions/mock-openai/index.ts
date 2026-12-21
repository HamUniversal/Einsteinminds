// CI-only OpenAI-compatible provider. This function must never be deployed to production.
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8" },
});

const state = (overrides: Record<string, unknown> = {}) => ({
  subjectArea: "mathematics",
  learnerLevel: "beginner",
  lessonGoal: "Practise addition with small whole numbers",
  currentConcept: "Addition",
  assessedConcept: "",
  independentCheck: false,
  understanding: "developing",
  lastCheck: "not_assessed",
  misconception: "",
  nextStep: "Try one short addition check",
  evidence: "",
  ...overrides,
});

const question = "What is 2 + 2?";
const newQuestion = "What is 3 + 2?";
const checkReply = (prefix = "Let's practise addition.", questionText = question) =>
  prefix + "\n" + questionText + "\n⟦EM_STATE⟧" + JSON.stringify(state()) + "⟦/EM_STATE⟧";
const answerReply = "Correct. Two plus two equals four.\n⟦EM_STATE⟧"
  + JSON.stringify(state({
    assessedConcept: "Addition",
    // Deliberately false model claim: server provenance must ignore this field.
    independentCheck: true,
    understanding: "developing",
    lastCheck: "correct",
    evidence: "The learner answered 4 to the question 2 + 2 without an intervening hint in this test turn.",
    nextStep: "",
  }))
  + "⟦/EM_STATE⟧";
const newAnswerReply = "Correct. Three plus two equals five.\n⟦EM_STATE⟧"
  + JSON.stringify(state({
    assessedConcept: "Addition",
    independentCheck: true,
    understanding: "developing",
    lastCheck: "correct",
    evidence: "The learner answered 5 to the new question 3 + 2.",
    nextStep: "",
  }))
  + "⟦/EM_STATE⟧";


const arithmeticQuestion = "What is 4 + 3?";
const arithmeticIssueReply = checkReply("Let's practise a new addition check.", arithmeticQuestion);
const contradictoryArithmeticReply = "Correct! 4 + 3 equals 5, not 7.\nTry another.\nWhat is 5 + 2?\n⟦EM_STATE⟧"
  + JSON.stringify(state({
    assessedConcept: "Addition",
    independentCheck: true,
    understanding: "developing",
    lastCheck: "incorrect",
    evidence: "The mock intentionally gives the wrong arithmetic result and outcome.",
    nextStep: "",
  }))
  + "⟦/EM_STATE⟧";

Deno.serve(async (req: Request) => {
  if (Deno.env.get("R42_TEST_MOCK_PROVIDER") !== "true") {
    return new Response("Not found", { status: 404 });
  }
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/models")) {
    return json({ data: [{ id: "openai/gpt-oss-20b" }] });
  }
  if (req.method !== "POST" || !url.pathname.endsWith("/chat/completions")) {
    return json({ error: { message: "Unsupported mock provider route." } }, 404);
  }
  const body = await req.json().catch(() => ({}));
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const latestUser = [...messages].reverse().find((message: any) => message?.role === "user");
  const prompt = typeof latestUser?.content === "string" ? latestUser.content : "";

  const systemMessage = messages.find((message: any) => message?.role === "system");
  const systemContent = typeof systemMessage?.content === "string" ? systemMessage.content : "";
  let content = "";
  const priorArithmeticQuestion = messages.some(
    (message: any) => message?.role === "assistant"
      && typeof message.content === "string"
      && message.content.includes(arithmeticQuestion),
  );
  if (prompt.includes("CURRICULUM-STAGING-SMOKE-DEU-JG4")) {
    const validContext = systemContent.includes("Jahrgangsstufe 4")
      && systemContent.includes("one-half metre")
      && systemContent.includes("three-quarters of an hour")
      && systemContent.includes("one-quarter litre")
      && systemContent.includes("proposed_unverified");
    if (!validContext) return json({ error: { message: "Germany Jahrgangsstufe 4 must receive its narrow end-of-primary measurement-fractions source context." } }, 500);
    content = "Germany Jahrgangsstufe 4 context received. A half metre is one of two equal parts of a metre. Can you show the same idea with a quarter litre?";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-DEU-JG5")) {
    const validContext = systemContent.includes("No source progression observation is registered for this exact selected level")
      && !systemContent.includes("one-half metre")
      && !systemContent.includes("three-quarters of an hour")
      && !systemContent.includes("one-quarter litre");
    if (!validContext) return json({ error: { message: "Germany Jahrgangsstufe 5 must not inherit the end-of-primary KMK observation." } }, 500);
    content = "There is no registered source progression for this selected level yet. We can practise original fraction foundations without claiming a German Jahrgangsstufe 5 alignment.";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-FRA-CM1")) {
    const validContext = systemContent.includes("For CM1")
      && systemContent.includes("Ordinary denominators are at most 20")
      && !systemContent.includes("Ordinary denominators are at most 60")
      && systemContent.includes("proposed_unverified");
    if (!validContext) return json({ error: { message: "France CM1 must receive only its own level-specific source context." } }, 500);
    content = "France CM1 context received. We can explore fractions greater than one using a number line. What might five quarters represent?";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-FRA-CM2")) {
    const validContext = systemContent.includes("For CM2")
      && systemContent.includes("Ordinary denominators are at most 60")
      && systemContent.includes("fractions of quantities")
      && !systemContent.includes("Ordinary denominators are at most 20");
    if (!validContext) return json({ error: { message: "France CM2 must receive only its own level-specific source context." } }, 500);
    content = "France CM2 context received. Let's work out a fraction of a quantity with a visual model. What is one third of twelve?";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-FRA-SIXIEME")) {
    const validContext = systemContent.includes("For Sixième")
      && systemContent.includes("quotient meaning")
      && systemContent.includes("connect it explicitly with division")
      && !systemContent.includes("Ordinary denominators are at most 20")
      && !systemContent.includes("Ordinary denominators are at most 60");
    if (!validContext) return json({ error: { message: "France Sixième must receive only its own level-specific quotient context." } }, 500);
    content = "France Sixième context received. A fraction can express a quotient: how would you share three units equally between four people?";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-FRA-5E")) {
    const validContext = systemContent.includes("No source progression observation is registered for this exact selected level")
      && !systemContent.includes("For CM1")
      && !systemContent.includes("For CM2")
      && !systemContent.includes("For Sixième");
    if (!validContext) return json({ error: { message: "France 5e must not inherit Cycle 3 progressions." } }, 500);
    content = "There is no registered source progression for this selected level yet. We can still practise the original fraction foundations without claiming French 5e alignment.";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-ESP-YEAR4")) {
    const validContext = systemContent.includes("Spain")
      && systemContent.includes("Cycle 2 (Years 3–4)")
      && systemContent.includes("proper fractions with denominators up to 12 in everyday contexts")
      && systemContent.includes("proposed_unverified");
    if (!validContext) return json({ error: { message: "Spain Year 4 must receive only the proposed Cycle 2 fraction source context." } }, 500);
    content = "Spain Cycle 2 source context received. We can practise fractions with equal parts; what would one quarter mean?";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-ESP-YEAR5")) {
    const validContext = systemContent.includes("No source progression observation is registered for this exact selected level")
      && !systemContent.includes("proper fractions with denominators up to 12 in everyday contexts");
    if (!validContext) return json({ error: { message: "Spain Year 5 must not inherit Cycle 2 progressions." } }, 500);
    content = "There is no registered source progression for this selected level yet. We can still practise the general draft fraction foundations without claiming a Spain Year 5 alignment.";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-SGP-P4")) {
    const validContext = systemContent.includes("Singapore")
      && systemContent.includes("Primary 4")
      && systemContent.includes("Work with mixed/improper fractions")
      && !systemContent.includes("compare/order unlike fractions with denominators up to 12");
    if (!validContext) return json({ error: { message: "Singapore Primary 4 curriculum context was not correctly isolated." } }, 500);
    content = "Singapore Primary 4 context received. Let's practise one small fraction idea. What does one half mean?";
  } else if (prompt.includes("CURRICULUM-STAGING-SMOKE-INDIA-NCERT-CLASS3")) {
    const validContext = systemContent.includes("NCERT Maths Mela")
      && systemContent.includes("Class 3")
      && systemContent.includes("chapter-level outcomes have not yet been extracted")
      && !systemContent.includes("CBSE Mathematics Class IX");
    if (!validContext) return json({ error: { message: "India NCERT Class 3 context was not correctly isolated." } }, 500);
    content = "NCERT Class 3 topic metadata received. Chapter-level outcomes are not yet assessed. What do you already know about equal parts?";
  } else if (prompt.includes("R42-CHECK-ARITHMETIC-START")) {
    content = arithmeticIssueReply;
  } else if (prompt.trim() === "7" && priorArithmeticQuestion) {
    content = contradictoryArithmeticReply;
  } else if (prompt.includes("R42-CHECK-WITHDRAW")) {
    await new Promise(resolve => setTimeout(resolve, 1800));
    content = answerReply;
  } else if (prompt.includes("R42-CHECK-PARALLEL")) {
    await new Promise(resolve => setTimeout(resolve, 1400));
    return json({
      id: crypto.randomUUID(),
      object: "chat.completion",
      model: body?.model || "openai/gpt-oss-20b",
      choices: [{ index: 0, message: { role: "assistant", content: answerReply }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    });
  }
  else if (prompt.includes("R42-CHECK-HINT-NEW")) {
    content = checkReply("Try a fresh addition check.", newQuestion);
  } else if (prompt.includes("R42-CHECK-ANSWER-NEW")) {
    content = newAnswerReply;
  } else if (prompt.includes("R42-CHECK-HINT")) {
    content = checkReply("Pair one with one more, then count the next pair.");
  } else if (prompt.includes("R42-CHECK-ANSWER")) {
    content = answerReply;
  } else if (prompt.includes("R42-CHECK-START")) {
    content = checkReply();
  } else {
    return json({ error: { message: "Unknown deterministic R42 integration prompt." } }, 400);
  }

  return json({
    id: crypto.randomUUID(),
    object: "chat.completion",
    model: body?.model || "openai/gpt-oss-20b",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
  });
});
