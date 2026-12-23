(function (root) {
  "use strict";

  const DOMAIN_IDS = new Set([
    "agri","arts","biz","culinary","design","early","emerging","eng","film","fit","game","health",
    "human","langcom","law","lead","ling","math","music","nat","social","space","uni","voca"
  ]);
  const DOMAIN_TERMS = Object.freeze({
    agri: ["agriculture","farming","environment","sustainability","ecology","climate"],
    arts: ["art","creative","creativity","drawing","painting","illustration"],
    biz: ["business","economics","finance","entrepreneurship","accounting","marketing"],
    culinary: ["culinary","cooking","food","baking","chef","kitchen"],
    design: ["design","innovation","prototype","product","making","craft"],
    early: ["early childhood","child development","preschool","early years"],
    emerging: ["emerging knowledge","artificial intelligence","future technology","frontier"],
    eng: ["engineering","technology","robotics","electronics","programming","coding"],
    film: ["film","photography","video","cinema","camera"],
    fit: ["fitness","sport","exercise","athletics","movement"],
    game: ["game design","interactive media","game development","game mechanics"],
    health: ["health","wellbeing","wellness","medicine","nutrition","anatomy"],
    human: ["history","philosophy","civilization","literature","culture"],
    langcom: ["communication","writing","reading","public speaking","literacy"],
    law: ["law","civics","society","citizenship","rights"],
    lead: ["leadership","personal development","career growth","management"],
    ling: ["linguistics","translation","languages","grammar","phonetics"],
    math: ["math","mathematics","algebra","geometry","calculus","statistics","numbers"],
    music: ["music","audio","instrument","singing","composition"],
    nat: ["science","biology","chemistry","physics","earth science","laboratory"],
    social: ["social science","psychology","sociology","politics","geography"],
    space: ["space","aerospace","astronomy","astrophysics","rockets"],
    uni: ["university","research","academic","thesis","scholarship"],
    voca: ["vocational","life skills","trade skills","workplace","apprenticeship"]
  });

  function plainObject(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  }
  function text(value, max = 180) {
    return typeof value === "string"
      ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
      : "";
  }
  function activeGoal(goals, dismissed) {
    if (!Array.isArray(goals)) return null;
    for (const candidate of goals.slice(0, 100)) {
      const goal = plainObject(candidate);
      const status = String(goal.status || (goal.done ? "completed" : "active")).toLowerCase();
      const goalText = text(goal.text, 180);
      const id = text(goal.id, 64);
      if (!goalText || goal.archived === true || goal.done === true || status === "completed" || status === "archived") continue;
      if (id && dismissed.has("goal:" + id)) continue;
      const domain = DOMAIN_IDS.has(goal.domain) ? goal.domain : "";
      return {
        id,
        feedbackKey: id ? "goal:" + id : "",
        text: goalText,
        domain,
        progress: Number.isFinite(Number(goal.progress)) ? Math.max(0, Math.min(100, Math.round(Number(goal.progress)))) : 0,
        priority: ["high","med","low"].includes(goal.priority) ? goal.priority : "med"
      };
    }
    return null;
  }
  function reviewCandidate(ledger, now, dismissed) {
    if (!Array.isArray(ledger)) return null;
    const due = ledger.map(item => plainObject(item)).filter(item => {
      const dueAt = Number(item.reviewDueAt);
      const key = text(item.key, 96);
      return key && !dismissed.has("review:" + key) && text(item.concept, 180)
        && item.status !== "secure"
        && Number.isFinite(dueAt) && dueAt > 0 && dueAt <= now;
    }).sort((a, b) => Number(a.reviewDueAt) - Number(b.reviewDueAt));
    if (!due.length) return null;
    const key = text(due[0].key, 96);
    return { key, feedbackKey: "review:" + key, topic: text(due[0].concept, 180), dueAt: Number(due[0].reviewDueAt) };
  }
  function pathwayCandidate(value, dismissed) {
    const path = plainObject(value);
    if (path.isComplete === true || !Array.isArray(path.modules)) return null;
    const modules = path.modules.slice(0, 80).map(plainObject);
    const available = module => {
      const id = text(module.id, 96);
      return id && ["ready","in-progress"].includes(module.status) && !dismissed.has("pathway:" + id);
    };
    const selected = modules.find(module => module.id === path.currentModuleId && available(module));
    const module = selected || modules.find(available);
    if (!module || !text(module.id, 96)) return null;
    const moduleId = text(module.id, 96);
    return {
      moduleId,
      feedbackKey: "pathway:" + moduleId,
      title: text(module.title || module.objective, 180) || "Continue your learning pathway",
      goal: text(path.goal || path.title, 180)
    };
  }

  function resolveUniversalRecommendations(input) {
    const data = plainObject(input);
    const now = Number.isFinite(Number(data.now)) ? Number(data.now) : Date.now();
    const dismissed = new Set(Array.isArray(data.dismissed)
      ? data.dismissed.slice(0, 100).map(value => text(value, 220)).filter(Boolean)
      : []);
    const goal = activeGoal(data.goals, dismissed);
    const review = reviewCandidate(data.masteryLedger, now, dismissed);
    const pathway = pathwayCandidate(data.learningPath, dismissed);
    let primary;

    if (review) {
      primary = { type: "review", reasonCode: "review_due", feedbackKey: review.feedbackKey, topic: review.topic, key: review.key, dueAt: review.dueAt };
    } else if (pathway) {
      primary = { type: "pathway", reasonCode: "continue_pathway", feedbackKey: pathway.feedbackKey, moduleId: pathway.moduleId, title: pathway.title, goal: pathway.goal };
    } else if (goal) {
      primary = { type: "goal", reasonCode: "active_goal", feedbackKey: goal.feedbackKey, goalId: goal.id, title: goal.text, domain: goal.domain };
    } else {
      primary = { type: "set_goal", reasonCode: "no_active_goal" };
    }

    const bankId = goal && goal.domain ? "b_" + goal.domain : "";
    const rawAssessment = bankId ? plainObject(plainObject(data.assessmentProgress)[bankId]) : {};
    const assessment = bankId ? {
      bankId,
      best: Math.max(0, ...["F","A","X"].map(level => Math.max(0, Math.min(100, Number(rawAssessment[level]) || 0)))),
      attempted: ["F","A","X"].some(level => Number(rawAssessment[level]) > 0)
    } : null;

    return {
      version: 1,
      primary,
      goal,
      assessment,
      surfaces: {
        explore: !!(goal && goal.domain),
        games: !!(goal && goal.domain),
        assessment: !!(goal && goal.domain)
      }
    };
  }

  function tokens(value) {
    return Array.from(new Set(text(value, 400).normalize("NFKC").toLowerCase().match(/[a-z0-9]{3,}/g) || []))
      .filter(word => !["the","and","for","with","from","into","about","learn","learning","goal","build","improve","understand","study","practice"].includes(word))
      .slice(0, 20);
  }
  function rankGoalResources(goalValue, records, limit = 3) {
    const goal = plainObject(goalValue);
    const domain = DOMAIN_IDS.has(goal.domain) ? goal.domain : "";
    if (!domain || !Array.isArray(records)) return [];
    const words = tokens(goal.text);
    return records.map((record, index) => {
      const item = plainObject(record);
      if (item.domain !== domain || !text(item.id, 160) || !/^https:\/\//i.test(String(item.url || ""))) return null;
      const haystack = text([item.name,item.desc,item.search].filter(Boolean).join(" "), 1800).toLowerCase();
      const score = words.reduce((total, word) => total + (haystack.includes(word) ? 1 : 0), 0);
      return { item, score, index };
    }).filter(entry => entry && entry.score > 0).sort((a,b) => b.score - a.score || a.index - b.index)
      .slice(0, Math.max(1, Math.min(6, Number(limit) || 3))).map(entry => entry.item);
  }
  function rankGoalGames(goalValue, games, limit = 3) {
    const goal = plainObject(goalValue);
    const domain = DOMAIN_IDS.has(goal.domain) ? goal.domain : "";
    if (!domain || !Array.isArray(games)) return [];
    const words = tokens(goal.text);
    const terms = (DOMAIN_TERMS[domain] || []).map(term => term.toLowerCase());
    return games.map((game, index) => {
      const item = plainObject(game);
      if (!text(item.id,160) || !/^https:\/\//i.test(String(item.url || ""))) return null;
      const haystack = text([item.name,item.desc,item.cat,item.search].filter(Boolean).join(" "), 1800).toLowerCase();
      const areaScore = terms.reduce((total, term) => total + (haystack.includes(term) ? 2 : 0), 0);
      const goalScore = words.reduce((total, word) => total + (haystack.includes(word) ? 1 : 0), 0);
      const score = areaScore + goalScore;
      return score > 0 ? { item, score, index } : null;
    }).filter(Boolean).sort((a,b) => b.score - a.score || a.index - b.index)
      .slice(0, Math.max(1, Math.min(6, Number(limit) || 3))).map(entry => entry.item);
  }

  root.EMUPERecommendations = Object.freeze({
    resolveUniversalRecommendations,
    rankGoalResources,
    rankGoalGames
  });
})(typeof globalThis !== "undefined" ? globalThis : this);
