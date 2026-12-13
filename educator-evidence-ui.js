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

  function educatorUser() {
    return typeof state !== "undefined" && state && state.user
      && state.user.userId
      && String(state.user.role || "").toLowerCase() === "educator";
  }

  function syncVisibility() {
    const visible = Boolean(educatorUser());
    panel.hidden = !visible;
    if (!visible) {
      form.reset();
      results.replaceChildren();
      status.textContent = "";
      submit.disabled = false;
      submit.textContent = "View shared evidence";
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
    name.textContent = label;
    const content = document.createElement("strong");
    content.textContent = value || "Not provided";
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

    const outcome = ["correct", "partial", "incorrect"].includes(item.observation.outcome)
      ? item.observation.outcome : "";
    const support = ["none", "cue", "hint", "scaffold", "worked_example", "full_solution", "unknown"]
      .includes(item.observation.supportLevel) ? item.observation.supportLevel : "";
    const independence = ["independent", "supported", "unknown"].includes(item.observation.independence)
      ? item.observation.independence : "";
    if (!outcome || !support || !independence) return false;

    const article = document.createElement("article");
    article.className = "edu-evidence-item";
    const title = document.createElement("h3");
    title.textContent = packId + " · " + packVersion;
    const date = document.createElement("div");
    date.className = "edu-evidence-date";
    date.textContent = "Recorded " + new Date(item.occurredAt).toLocaleString();
    const facts = document.createElement("div");
    facts.className = "edu-evidence-facts";
    addFact(facts, "Competency", competency.competencyId);
    addFact(facts, "Outcome", outcome);
    addFact(facts, "Support", support);
    addFact(facts, "Independence", independence);
    article.append(title, date, facts);
    results.appendChild(article);
    return true;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!educatorUser()) {
      setStatus("Sign in with an educator account to continue.", "warning");
      return;
    }

    const tenantRef = tenantInput.value.trim();
    const learnerRef = learnerInput.value.trim();
    if (!OPAQUE_REF.test(tenantRef) || !OPAQUE_REF.test(learnerRef)) {
      results.replaceChildren();
      setStatus("Enter both institution-provided opaque references (3–160 characters).", "warning");
      return;
    }
    if (typeof emGetSupabase !== "function") {
      setStatus("The secure account service is unavailable. Refresh and try again.", "error");
      return;
    }

    results.replaceChildren();
    setStatus("Checking this exact assignment and current sharing permissions…", "neutral");
    submit.disabled = true;
    submit.textContent = "Checking…";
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

      const displayed = data.items.reduce((count, item) =>
        renderRecord(item, tenantRef, learnerRef) ? count + 1 : count, 0);
      if (displayed === 0) {
        setStatus("No eligible evidence is currently shared for this learner.", "neutral");
      } else {
        setStatus(displayed + " shared evidence record" + (displayed === 1 ? "" : "s") + " shown (maximum 25 per request).", "success");
      }
    } catch (_error) {
      results.replaceChildren();
      setStatus("The learner assignment or current sharing permission could not be verified. Check the two references or contact your institution administrator.", "error");
    } finally {
      submit.disabled = false;
      submit.textContent = "View shared evidence";
    }
  });
})();
