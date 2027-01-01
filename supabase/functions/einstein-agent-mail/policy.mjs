export const EINSTEIN_AGENT_MAILBOX_ID = "AC13320f0c128ebb04d3a50b845a5f";
export const EINSTEIN_AGENT_MAILBOX_ADDRESS = "hello@einsteinminds.com";
export const HOSTINGER_MAIL_API_BASE = "https://api.mail.hostinger.com";
export const EINSTEIN_AGENT_MAIL_MAX_LIST = 15;
export const EINSTEIN_AGENT_MAIL_MAX_TRIAGE = 10;
export const EINSTEIN_AGENT_MAIL_MAX_REPLY_INSTRUCTIONS = 1200;
export const EINSTEIN_AGENT_MAIL_MAX_BODY_CHARS = 12000;

export function parseEinsteinAgentMailRequest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, reason: "invalid_request" };
  }
  const action = value.action;
  if (action === "inbox") {
    const limit = Number.isInteger(value.limit) ? value.limit : 10;
    return { ok: true, action, limit: Math.max(1, Math.min(EINSTEIN_AGENT_MAIL_MAX_LIST, limit)) };
  }
  if (action === "triage") {
    const limit = Number.isInteger(value.limit) ? value.limit : 10;
    return { ok: true, action, limit: Math.max(1, Math.min(EINSTEIN_AGENT_MAIL_MAX_TRIAGE, limit)) };
  }
  if (action === "draft_reply") {
    const uid = Number(value.uid);
    const instructions = typeof value.instructions === "string" ? value.instructions.trim() : "";
    if (!Number.isSafeInteger(uid) || uid < 1) return { ok: false, reason: "invalid_message_id" };
    if (instructions.length < 3 || instructions.length > EINSTEIN_AGENT_MAIL_MAX_REPLY_INSTRUCTIONS) {
      return { ok: false, reason: "invalid_reply_instructions" };
    }
    return { ok: true, action, uid, instructions };
  }
  return { ok: false, reason: "action_not_allowed" };
}

export function hostingerData(payload) {
  if (payload && payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
    && Object.prototype.hasOwnProperty.call(payload.data, "data")) {
    return payload.data.data;
  }
  return payload?.data ?? payload;
}

export function normalizeMailboxMessage(value) {
  const item = value && typeof value === "object" ? value : {};
  const from = item.from && typeof item.from === "object" ? item.from : {};
  return {
    uid: Number(item.uid),
    date: typeof item.date === "string" ? item.date : "",
    subject: String(item.subject || "(no subject)").slice(0, 998),
    from: String(from.address || "").slice(0, 320),
    from_name: String(from.name || "").slice(0, 255),
    unseen: item.unseen === true,
    flags: Array.isArray(item.flags) ? item.flags.filter((flag) => typeof flag === "string").slice(0, 20) : [],
  };
}

export function validTriageItems(value, allowedUids) {
  if (!value || typeof value !== "object" || !Array.isArray(value.items)) return [];
  const allowed = new Set(allowedUids);
  const categories = new Set(["Urgent", "Action required", "Waiting for reply", "FYI/Newsletter", "Other"]);
  const output = [];
  for (const entry of value.items) {
    const uid = Number(entry?.uid);
    if (!Number.isSafeInteger(uid) || !allowed.has(uid) || output.some((item) => item.uid === uid)) continue;
    const category = categories.has(entry.category) ? entry.category : "Other";
    output.push({
      uid,
      category,
      summary: String(entry.summary || "No summary available.").slice(0, 500),
      next_action: String(entry.next_action || "Review this message.").slice(0, 300),
    });
  }
  return output;
}

export function normalizeReplyDraft(value, originalSubject) {
  const text = typeof value?.text === "string" ? value.text.trim() : "";
  if (!text || text.length > 8000) return null;
  const subject = typeof value?.subject === "string" && value.subject.trim()
    ? value.subject.trim().slice(0, 998)
    : (String(originalSubject || "(no subject)").toLowerCase().startsWith("re:")
      ? String(originalSubject).slice(0, 998)
      : ("Re: " + String(originalSubject || "(no subject)")).slice(0, 998));
  return { subject, text };
}
