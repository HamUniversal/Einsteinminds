"use strict";

/*
 * Read-only educator view for the existing Assessments page.
 * The profile persona controls visibility only. The Edge Function and its
 * service-side capability checks remain the sole authorization boundary.
 */
(() => {
  const panel = document.getElementById("educatorEvidencePanel");
  const form = document.getElementById("educatorEvidenceForm");
  const status = document.getElementById("eduEvidenceStatus");
  const results = document.getElementById("eduEvidenceResults");
  const submit = document.getElementById("eduEvidenceSubmit");
  const tenantInput = document.getElementById("eduTenantRef");
  const learnerInput = document.getElementById("eduLearnerRef");
  if (!panel || !form || !status || !results || !submit || !tenantInput || !learnerInput) return;

  const OPAQUE_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/;
  const PAGE_LIMIT = 25;
  let requestSequence = 0;
  let activeUserId = null;

  function educatorUser() {
    return typeof state !== "undefined" && state && state.user
      && state.user.userId
      && String(state.user.role || "").toLowerCase() === "educator";
  }

  function syncVisibility() {
    const visible = Boolean(educatorUser());
    const currentUserId = visible ? String(state.user.userId) : null;
    const accountChanged = currentUserId !== activeUserId;
    activeUserId = currentUserId;
    panel.hidden = !visible;
    if (accountChanged || !visible || state.route !== "assessment") {
      // Invalidate in-flight responses and clear learner-specific data whenever
      // the account changes or the educator leaves the Assessments page.
      requestSequence++;
      form.reset();
      results.replaceChildren();
      status.textContent = "";
      submit.disabled = false;
      submit.textContent = t("edu.view");
    }
  }

  // Re-check visibility after the host app renders or restores an auth session.
  const originalRender = window.render;
  if (typeof originalRender === "function" && !originalRender.__educatorEvidenceWrapped) {
    const wrappedRender = function (...args) {
      const value = originalRender.apply(this, args);
      syncVisibility();
      return value;
    };
    wrappedRender.__educatorEvidenceWrapped = true;
    window.render = wrappedRender;
  }
  syncVisibility();

  function setStatus(message, tone) {
    status.textContent = message;
    status.dataset.tone = tone || "neutral";
  }

  function addFact(parent, label, value) {
    const fact = document.createElement("div");
    fact.className = "edu-evidence-fact";
    const name = document.createElement("span");
    name.textContent = t(label);
    const content = document.createElement("strong");
    content.textContent = value || t("edu.notProvided");
    fact.append(name, content);
    parent.appendChild(fact);
  }

  function renderRecord(item, tenantRef, learnerRef) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || item.schemaVersion !== "1.1.0"
      || item.tenantRef !== tenantRef
      || item.learnerRef !== learnerRef
      || typeof item.occurredAt !== "string"
      || !Number.isFinite(Date.parse(item.occurredAt))
      || !item.domainPackRef || typeof item.domainPackRef !== "object"
      || !Array.isArray(item.competencyRefs)
      || !item.observation || typeof item.observation !== "object") return false;

    const packId = typeof item.domainPackRef.packId === "string" ? item.domainPackRef.packId : "";
    const packVersion = typeof item.domainPackRef.packVersion === "string" ? item.domainPackRef.packVersion : "";
    const competency = item.competencyRefs[0];
    if (!packId || !packVersion || !competency || typeof competency !== "object"
      || typeof competency.competencyId !== "string") return false;

    const outcomeLabels = {
      correct: "edu.resultCorrect",
      partial: "edu.resultPartial",
      incorrect: "edu.resultIncorrect"
    };
    const supportLabels = {
      none: "edu.supportNone",
      cue: "edu.supportCue",
      hint: "edu.supportHint",
      scaffold: "edu.supportScaffold",
      worked_example: "edu.supportWorked",
      full_solution: "edu.supportFull",
      unknown: "edu.supportUnknown"
    };
    const independenceLabels = {
      independent: "edu.independent",
      supported: "edu.supported",
      unknown: "edu.independenceUnknown"
    };
    const hasLabel = (map, value) => Object.prototype.hasOwnProperty.call(map, value);
    const outcome = hasLabel(outcomeLabels, item.observation.outcome)
      ? t(outcomeLabels[item.observation.outcome]) : "";
    const support = hasLabel(supportLabels, item.observation.supportLevel)
      ? t(supportLabels[item.observation.supportLevel]) : "";
    const independence = hasLabel(independenceLabels, item.observation.independence)
      ? t(independenceLabels[item.observation.independence]) : "";
    if (!outcome || !support || !independence) return false;

    const article = document.createElement("article");
    article.className = "edu-evidence-item";
    const title = document.createElement("h3");
    title.textContent = packId + " · " + packVersion;
    const date = document.createElement("div");
    date.className = "edu-evidence-date";
    const dateLocale = LOCALES[LANG_IDX[LANG]].bcp;
    const recorded = new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.occurredAt));
    date.textContent = t("edu.recorded", { date: recorded });
    const facts = document.createElement("div");
    facts.className = "edu-evidence-facts";
    addFact(facts, "edu.competency", competency.competencyId);
    addFact(facts, "edu.outcome", outcome);
    addFact(facts, "edu.support", support);
    addFact(facts, "edu.independence", independence);
    article.append(title, date, facts);
    results.appendChild(article);
    return true;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!educatorUser()) {
      setStatus(t("edu.signIn"), "warning");
      return;
    }

    const tenantRef = tenantInput.value.trim();
    const learnerRef = learnerInput.value.trim();
    if (!OPAQUE_REF.test(tenantRef) || !OPAQUE_REF.test(learnerRef)) {
      results.replaceChildren();
      setStatus(t("edu.invalidRefs"), "warning");
      return;
    }
    if (typeof emGetSupabase !== "function") {
      setStatus(t("edu.serviceUnavailable"), "error");
      return;
    }

    results.replaceChildren();
    const activeRequest = ++requestSequence;
    setStatus(t("edu.checking"), "neutral");
    submit.disabled = true;
    submit.textContent = t("edu.loading");
    try {
      const supabase = await emGetSupabase();
      const { data, error } = await supabase.functions.invoke("tenant-learning-evidence", {
        body: {
          action: "list",
          tenant_ref: tenantRef,
          learner_ref: learnerRef,
          limit: PAGE_LIMIT
        }
      });
      if (error) throw error;
      if (!data || data.ok !== true || data.schema_version !== "1.1.0" || !Array.isArray(data.items)) {
        throw new Error("The evidence response could not be verified.");
      }
      if (activeRequest !== requestSequence || !educatorUser() || state.route !== "assessment") return;

      const displayed = data.items.reduce((count, item) =>
        renderRecord(item, tenantRef, learnerRef) ? count + 1 : count, 0);
      if (displayed === 0) {
        setStatus(t("edu.noEvidence"), "neutral");
      } else {
        setStatus(t(displayed === 1 ? "edu.oneRecord" : "edu.manyRecords", { count: displayed }), "success");
      }
    } catch (_error) {
      if (activeRequest === requestSequence && educatorUser() && state.route === "assessment") {
        results.replaceChildren();
        setStatus(t("edu.accessError"), "error");
      }
    } finally {
      if (activeRequest === requestSequence && educatorUser() && state.route === "assessment") {
        submit.disabled = false;
        submit.textContent = t("edu.view");
      }
    }
  });
})();
