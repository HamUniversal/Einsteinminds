import assert from "node:assert/strict";
import test from "node:test";
import {
  EINSTEIN_AGENT_MAILBOX_ID,
  EINSTEIN_AGENT_MAILBOX_ADDRESS,
  EINSTEIN_AGENT_MAIL_MAX_LIST,
  EINSTEIN_AGENT_MAIL_MAX_TRIAGE,
  hostingerData,
  normalizeMailboxMessage,
  normalizeReplyDraft,
  parseEinsteinAgentMailRequest,
  validTriageItems,
} from "./policy.mjs";

test("mailbox scope is fixed to the approved owner mailbox", () => {
  assert.equal(EINSTEIN_AGENT_MAILBOX_ID, "AC13320f0c128ebb04d3a50b845a5f");
  assert.equal(EINSTEIN_AGENT_MAILBOX_ADDRESS, "hello@einsteinminds.com");
});

test("inbox request bounds result count", () => {
  assert.deepEqual(parseEinsteinAgentMailRequest({ action: "inbox", limit: 999 }), {
    ok: true, action: "inbox", limit: EINSTEIN_AGENT_MAIL_MAX_LIST,
  });
});

test("triage is bounded to ten messages", () => {
  assert.deepEqual(parseEinsteinAgentMailRequest({ action: "triage", limit: 100 }), {
    ok: true, action: "triage", limit: EINSTEIN_AGENT_MAIL_MAX_TRIAGE,
  });
});

test("draft requires a valid message UID and explicit instructions", () => {
  assert.equal(parseEinsteinAgentMailRequest({ action: "draft_reply", uid: 0, instructions: "Reply" }).ok, false);
  assert.equal(parseEinsteinAgentMailRequest({ action: "draft_reply", uid: 42, instructions: "  " }).ok, false);
  assert.deepEqual(parseEinsteinAgentMailRequest({ action: "draft_reply", uid: 42, instructions: "Confirm receipt" }), {
    ok: true, action: "draft_reply", uid: 42, instructions: "Confirm receipt",
  });
});

test("arbitrary write actions are rejected", () => {
  for (const action of ["send", "delete", "move", "archive", "forward", "label"]) {
    assert.equal(parseEinsteinAgentMailRequest({ action }).ok, false);
  }
});

test("nested Hostinger response data is normalized", () => {
  assert.deepEqual(hostingerData({ data: { data: [{ uid: 2 }] } }), [{ uid: 2 }]);
  assert.deepEqual(hostingerData({ data: [{ uid: 3 }] }), [{ uid: 3 }]);
});

test("message output keeps only approved metadata fields", () => {
  assert.deepEqual(normalizeMailboxMessage({
    uid: 7, date: "2027-01-01T12:00:00Z", subject: "Hello",
    from: { address: "test@example.test", name: "Synthetic" }, unseen: true,
    flags: ["\\Seen"], secret: "must not escape",
  }), {
    uid: 7, date: "2027-01-01T12:00:00Z", subject: "Hello",
    from: "test@example.test", from_name: "Synthetic", unseen: true, flags: ["\\Seen"],
  });
});

test("triage output only accepts message IDs in the requested batch", () => {
  assert.deepEqual(validTriageItems({ items: [
    { uid: 4, category: "Urgent", summary: "Deadline", next_action: "Reply today" },
    { uid: 999, category: "Urgent", summary: "Unrelated", next_action: "Ignore" },
    { uid: 5, category: "Made-up", summary: "Unknown category", next_action: "Review" },
  ] }, [4, 5]), [
    { uid: 4, category: "Urgent", summary: "Deadline", next_action: "Reply today" },
    { uid: 5, category: "Other", summary: "Unknown category", next_action: "Review" },
  ]);
});

test("reply drafts never contain an empty body and default to Re subject", () => {
  assert.deepEqual(normalizeReplyDraft({ text: "Thanks, I received this." }, "Project update"), {
    subject: "Re: Project update", text: "Thanks, I received this.",
  });
  assert.equal(normalizeReplyDraft({ text: " " }, "Project update"), null);
});
