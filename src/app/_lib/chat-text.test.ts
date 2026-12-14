import { describe, expect, it } from "vitest";

import {
  chatAvailabilityLabel,
  chatHref,
  checkReply,
  chronologicalMessages,
  displayName,
  GENERIC_REPLY_ERROR,
  inboxDate,
  initial,
  lastMessagePreview,
  loginToChatHref,
  markReadBoundary,
  messageTime,
  replyFailure,
  unreadBadge,
  unreadLabel,
} from "~/app/_lib/chat-text";
import { MESSAGE_MAX_LENGTH } from "~/lib/validators/conversation";

// 6 Dec 2026, 15:30 in Madrid (UTC+1).
const now = new Date("2026-12-06T14:30:00Z");

describe("links", () => {
  it("builds the chat URL and a login that comes back to it", () => {
    expect(chatHref("c1")).toBe("/chats/c1");
    expect(loginToChatHref("/chats/c1")).toBe(
      "/login?callbackUrl=%2Fchats%2Fc1",
    );
  });

  it("never sends the login to another site", () => {
    expect(loginToChatHref("//evil.com")).toBe("/login?callbackUrl=%2F");
  });
});

describe("chatAvailabilityLabel", () => {
  it("marks only the listings that can't be visited as usual", () => {
    expect(chatAvailabilityLabel("AVAILABLE")).toBeNull();
    expect(chatAvailabilityLabel("RESERVED")).toBe("Reserved");
    expect(chatAvailabilityLabel("CLOSED")).toBe("Closed");
    expect(chatAvailabilityLabel("UNAVAILABLE")).toBe("No longer available");
  });
});

describe("dates", () => {
  it("shows the time for today, in Madrid time", () => {
    expect(inboxDate(new Date("2026-12-06T08:05:00Z"), now)).toBe("09:05");
    expect(messageTime(new Date("2026-12-06T08:05:00Z"), now)).toBe("09:05");
  });

  it("uses Madrid's day, not UTC's, to decide what is today", () => {
    // 23:30 UTC on the 5th is already 00:30 on the 6th in Madrid.
    expect(inboxDate(new Date("2026-12-05T23:30:00Z"), now)).toBe("00:30");
  });

  it("shows the day for earlier this year and adds the year before", () => {
    expect(inboxDate(new Date("2026-11-20T10:00:00Z"), now)).toBe("20 Nov");
    expect(inboxDate(new Date("2025-11-20T10:00:00Z"), now)).toBe(
      "20 Nov 2025",
    );
    expect(messageTime(new Date("2026-11-20T10:00:00Z"), now)).toBe(
      "20 Nov, 11:00",
    );
  });
});

describe("inbox texts", () => {
  it("caps the unread badge and names it for screen readers", () => {
    expect(unreadBadge(3)).toBe("3");
    expect(unreadBadge(120)).toBe("99+");
    expect(unreadLabel(1)).toBe("1 unread message");
    expect(unreadLabel(4)).toBe("4 unread messages");
  });

  it("prefixes the user's own last message", () => {
    expect(lastMessagePreview({ senderId: "me", preview: "Hi" }, "me")).toBe(
      "You: Hi",
    );
    expect(lastMessagePreview({ senderId: "you", preview: "Hi" }, "me")).toBe(
      "Hi",
    );
    expect(lastMessagePreview(null, "me")).toBe("No messages yet");
  });

  it("falls back when the other person has no name", () => {
    expect(displayName("  Marta ")).toBe("Marta");
    expect(displayName(null)).toBe("dovivo user");
    expect(initial("àlex")).toBe("À");
    expect(initial(null)).toBe("?");
  });
});

describe("chronologicalMessages", () => {
  it("puts older pages first and drops a message repeated across pages", () => {
    const pages = [
      { items: [{ id: "m3" }, { id: "m4" }] },
      { items: [{ id: "m1" }, { id: "m2" }, { id: "m3" }] },
    ];
    expect(chronologicalMessages(pages).map((m) => m.id)).toEqual([
      "m1",
      "m2",
      "m3",
      "m4",
    ]);
  });

  it("keeps the newer page's copy of a repeated message", () => {
    const pages = [
      {
        items: [
          { id: "m2", readAt: "now" },
          { id: "m3", readAt: null },
        ],
      },
      {
        items: [
          { id: "m1", readAt: null },
          { id: "m2", readAt: null },
        ],
      },
    ];
    expect(chronologicalMessages(pages)).toEqual([
      { id: "m1", readAt: null },
      { id: "m2", readAt: "now" },
      { id: "m3", readAt: null },
    ]);
  });
});

describe("markReadBoundary", () => {
  const read = new Date("2026-12-06T10:00:00Z");

  it("marks up to the newest shown message when a received one is unread", () => {
    const messages = [
      { id: "m1", senderId: "you", readAt: null },
      { id: "m2", senderId: "me", readAt: null },
    ];
    expect(markReadBoundary(messages, "me")).toBe("m2");
  });

  it("does nothing when only the user's own messages are unread", () => {
    const messages = [
      { id: "m1", senderId: "you", readAt: read },
      { id: "m2", senderId: "me", readAt: null },
    ];
    expect(markReadBoundary(messages, "me")).toBeNull();
    expect(markReadBoundary([], "me")).toBeNull();
  });
});

describe("checkReply", () => {
  it("uses the server's rules: not blank, at most the limit", () => {
    expect(checkReply("  ")).toBe("Write a message.");
    expect(checkReply(" Hi ")).toBeNull();
    expect(checkReply("a".repeat(MESSAGE_MAX_LENGTH + 1))).toBe(
      `A message can have at most ${MESSAGE_MAX_LENGTH} characters.`,
    );
  });
});

describe("replyFailure", () => {
  const error = (code: string, fieldErrors?: Record<string, string[]>) => ({
    message: "",
    data: { code, zodError: fieldErrors ? { fieldErrors } : null },
  });

  it("sends a user without a session to the login", () => {
    expect(replyFailure(error("UNAUTHORIZED"))).toEqual({ kind: "login" });
  });

  it("shows the server's text error under the field", () => {
    expect(
      replyFailure(error("BAD_REQUEST", { body: ["Write a message."] })),
    ).toEqual({ kind: "field", message: "Write a message." });
    expect(replyFailure(error("BAD_REQUEST"))).toEqual({
      kind: "form",
      message: GENERIC_REPLY_ERROR,
    });
  });

  it("explains a full quota and a chat that is gone", () => {
    expect(replyFailure(error("TOO_MANY_REQUESTS"))).toEqual({
      kind: "form",
      message: "You've sent too many messages. Please try again later.",
    });
    expect(replyFailure(error("NOT_FOUND"))).toEqual({
      kind: "form",
      message: "This chat isn't available any more.",
    });
  });

  it("falls back to a generic error for network and server errors", () => {
    expect(replyFailure(new Error("offline"))).toEqual({
      kind: "form",
      message: GENERIC_REPLY_ERROR,
    });
    expect(replyFailure(null)).toEqual({
      kind: "form",
      message: GENERIC_REPLY_ERROR,
    });
  });
});
