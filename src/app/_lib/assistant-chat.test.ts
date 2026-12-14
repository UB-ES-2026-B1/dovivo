import { describe, expect, it } from "vitest";

import {
  ASSISTANT_MAX_MESSAGE_LENGTH,
  ASSISTANT_MAX_MESSAGES,
  assistantChatSchema,
} from "~/lib/validators/assistant";
import {
  assistantErrorMessage,
  canContinue,
  nextConversation,
  type ChatEntry,
} from "./assistant-chat";

const turns = (length: number): ChatEntry[] =>
  Array.from({ length }, (_, index) =>
    index % 2 === 0
      ? { role: "user", content: `Question ${index}` }
      : { role: "assistant", content: `Answer ${index}`, suggestContact: true },
  );

describe("nextConversation", () => {
  it("appends the trimmed draft and drops the widget-only fields", () => {
    const result = nextConversation(turns(2), "  And a draft?  ");

    expect(result).toEqual({
      ok: true,
      messages: [
        { role: "user", content: "Question 0" },
        { role: "assistant", content: "Answer 1" },
        { role: "user", content: "And a draft?" },
      ],
    });
    // What it builds is always valid for the server.
    if (result.ok) {
      expect(
        assistantChatSchema.safeParse({ messages: result.messages }).success,
      ).toBe(true);
    }
  });

  it.each([
    ["a blank draft", "   "],
    ["a draft that is too long", "a".repeat(ASSISTANT_MAX_MESSAGE_LENGTH + 1)],
  ])("rejects %s with the server's message", (_case, draft) => {
    const result = nextConversation([], draft);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).not.toBe("");
  });

  it("asks to start a new conversation once the limit is reached", () => {
    const full = turns(ASSISTANT_MAX_MESSAGES);

    expect(canContinue(full)).toBe(false);
    expect(nextConversation(full, "One more")).toEqual({
      ok: false,
      error: "This conversation is too long. Start a new one.",
    });
  });

  it("still allows the last message that fits", () => {
    const almost = turns(ASSISTANT_MAX_MESSAGES - 2);

    expect(canContinue(almost)).toBe(true);
    expect(nextConversation(almost, "Last one").ok).toBe(true);
  });
});

describe("assistantErrorMessage", () => {
  it("uses the server's text for the daily quota", () => {
    expect(assistantErrorMessage("TOO_MANY_REQUESTS", "Try tomorrow.")).toBe(
      "Try tomorrow.",
    );
  });

  it.each([
    "PRECONDITION_FAILED",
    "UNAUTHORIZED",
    "BAD_REQUEST",
    "INTERNAL_SERVER_ERROR",
    undefined,
  ])("has a message for %s", (code) => {
    expect(assistantErrorMessage(code)).toMatch(/\w/);
  });
});
