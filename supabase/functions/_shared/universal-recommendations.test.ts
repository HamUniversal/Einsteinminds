import "../../../upe-recommendations.js";

const engine = globalThis.EMUPERecommendations;
if (!engine) throw new Error("UPE recommendation engine did not register.");

Deno.test("prioritizes due Tutor review before pathway and goal suggestions", () => {
  const plan = engine.resolveUniversalRecommendations({
    now: 1000,
    goals: [{ id: "g1", text: "Learn algebra", domain: "math" }],
    learningPath: { currentModuleId: "m1", modules: [{ id: "m1", title: "Fractions", status: "ready" }] },
    masteryLedger: [{ key: "k1", concept: "Fractions", status: "developing", reviewDueAt: 900 }]
  });
  if (plan.primary.type !== "review" || plan.primary.key !== "k1") throw new Error("A due review should be the next step.");
});

Deno.test("continues a valid current pathway when no review is due", () => {
  const plan = engine.resolveUniversalRecommendations({
    now: 1000,
    goals: [{ id: "g1", text: "Learn algebra", domain: "math" }],
    learningPath: { currentModuleId: "m1", modules: [{ id: "m1", title: "Fractions", status: "in-progress" }] },
    masteryLedger: [{ key: "k1", concept: "Fractions", status: "secure", reviewDueAt: 900 }]
  });
  if (plan.primary.type !== "pathway" || plan.primary.moduleId !== "m1") throw new Error("The active pathway should be resumed.");
});

Deno.test("uses only the first active user-selected goal and ignores archived or completed goals", () => {
  const plan = engine.resolveUniversalRecommendations({
    goals: [
      { id: "old", text: "Old goal", archived: true, domain: "arts" },
      { id: "done", text: "Completed goal", done: true, domain: "arts" },
      { id: "active", text: "Learn statistics", domain: "math", progress: 20 },
      { id: "later", text: "Learn painting", domain: "arts" }
    ]
  });
  if (plan.primary.type !== "goal" || plan.goal.id !== "active" || plan.goal.domain !== "math") {
    throw new Error("Recommendations must use the first active goal selected by the user.");
  }
});

Deno.test("does not invent an area when the user has not explicitly chosen one", () => {
  const plan = engine.resolveUniversalRecommendations({ goals: [{ id: "g", text: "Learn statistics" }] });
  if (plan.goal.domain !== "" || plan.assessment !== null || plan.surfaces.explore || plan.surfaces.games) {
    throw new Error("An unspecified goal area must not be guessed.");
  }
});

Deno.test("does not recommend a locked or completed Tutor pathway module", () => {
  const plan = engine.resolveUniversalRecommendations({
    learningPath: { currentModuleId: "m1", modules: [{ id: "m1", title: "Start", status: "completed" }, { id: "m2", title: "Locked", status: "locked" }] }
  });
  if (plan.primary.type !== "set_goal") throw new Error("Completed or locked modules must not be promoted.");
});

Deno.test("resource suggestions remain inside the selected goal area and prefer textual matches", () => {
  const records = [
    { id: "math:1", domain: "math", name: "Algebra practice", desc: "Linear equations", url: "https://example.com/a" },
    { id: "arts:1", domain: "arts", name: "Painting", desc: "Colour theory", url: "https://example.com/b" },
    { id: "math:2", domain: "math", name: "Statistics", desc: "Data analysis", url: "https://example.com/c" }
  ];
  const result = engine.rankGoalResources({ domain: "math", text: "Practice statistics data analysis" }, records, 2);
  if (result.length !== 1 || result[0].id !== "math:2" || result.some(item => item.domain !== "math")) {
    throw new Error("Resource recommendations must respect the chosen area and rank goal text matches.");
  }
});

Deno.test("game suggestions require a match in the chosen area", () => {
  const games = [
    { id: "g1", name: "Algebra Quest", cat: "Math", search: "algebra numbers", url: "https://example.com/game" },
    { id: "g2", name: "Watercolour World", cat: "Arts", search: "painting art", url: "https://example.com/art" }
  ];
  const result = engine.rankGoalGames({ domain: "math", text: "Practice algebra" }, games, 3);
  if (result.length !== 1 || result[0].id !== "g1") throw new Error("Only matching goal-area games should be suggested.");
});

Deno.test("sanitizes goal text and ignores malformed learning evidence", () => {
  const plan = engine.resolveUniversalRecommendations({
    goals: [{ id: "g", text: "  Learn math\nplease\u0000  ", domain: "not-real" }],
    masteryLedger: [{ key: "bad", concept: "Anything", status: "secure", reviewDueAt: 2 }]
  });
  if (plan.goal.text.includes("\n") || plan.goal.text.includes("\u0000") || plan.goal.domain !== "") {
    throw new Error("Goal context must be bounded and cleaned before use.");
  }
});

Deno.test("does not surface unrelated resources from the same area when no goal terms match", () => {
  const records = [
    { id: "math:unrelated", domain: "math", name: "Geometry puzzles", desc: "Shapes and angles", url: "https://example.com/geometry" }
  ];
  const result = engine.rankGoalResources({ domain: "math", text: "Practice statistics data analysis" }, records, 3);
  if (result.length !== 0) throw new Error("Resource recommendations must match goal wording, not only the domain.");
});

Deno.test("session dismissal skips a due review and selects the next due topic", () => {
  const plan = engine.resolveUniversalRecommendations({
    now: 1000,
    masteryLedger: [
      { key: "first", concept: "Fractions", status: "developing", reviewDueAt: 700 },
      { key: "second", concept: "Decimals", status: "developing", reviewDueAt: 800 }
    ],
    dismissed: ["review:first"]
  });
  if (plan.primary.type !== "review" || plan.primary.key !== "second") {
    throw new Error("A dismissed review should be skipped for this session.");
  }
});

Deno.test("session dismissal skips the current pathway module without promoting locked modules", () => {
  const plan = engine.resolveUniversalRecommendations({
    learningPath: {
      currentModuleId: "m1",
      modules: [
        { id: "m1", title: "Fractions", status: "ready" },
        { id: "m2", title: "Decimals", status: "in-progress" },
        { id: "m3", title: "Algebra", status: "locked" }
      ]
    },
    dismissed: ["pathway:m1"]
  });
  if (plan.primary.type !== "pathway" || plan.primary.moduleId !== "m2") {
    throw new Error("The next eligible module should replace a dismissed suggestion.");
  }
});

Deno.test("session dismissal advances to the next active user-selected goal", () => {
  const plan = engine.resolveUniversalRecommendations({
    goals: [
      { id: "g1", text: "Learn algebra", domain: "math" },
      { id: "g2", text: "Learn painting", domain: "arts" }
    ],
    dismissed: ["goal:g1"]
  });
  if (plan.primary.type !== "goal" || plan.goal.id !== "g2" || plan.goal.domain !== "arts") {
    throw new Error("A dismissed goal should be skipped without changing the saved goal list.");
  }
});
