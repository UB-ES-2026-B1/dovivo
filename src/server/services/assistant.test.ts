import { type TRPCError } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASSISTANT_SYSTEM_PROMPT,
  CONTACT_MARKER,
  chatWithAssistant,
} from "./assistant";
import { ASSISTANT_FAQ } from "./assistant-faq";
import { type AssistantProvider } from "./assistant-provider";
import { createRateLimiter } from "./rate-limit";

const complete = vi.fn<AssistantProvider["complete"]>();
const provider: AssistantProvider = { complete };
const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
const input = {
  messages: [{ role: "user" as const, content: "How do I publish a home?" }],
};
const chat = () => chatWithAssistant(provider, "user_1", input, limiter);

beforeEach(() => {
  vi.clearAllMocks();
  limiter.reset();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("chatWithAssistant", () => {
  it("sends the FAQ as the system prompt and the conversation as is", async () => {
    complete.mockResolvedValue({
      text: "Go to Publish and fill in the form.",
      refused: false,
    });

    await expect(chat()).resolves.toEqual({
      reply: "Go to Publish and fill in the form.",
      suggestContact: false,
    });
    expect(complete).toHaveBeenCalledWith({
      system: ASSISTANT_SYSTEM_PROMPT,
      messages: input.messages,
    });
    expect(ASSISTANT_SYSTEM_PROMPT).toContain(ASSISTANT_FAQ);
  });

  it("turns the contact marker into suggestContact and removes it from the reply", async () => {
    complete.mockResolvedValue({
      text: `I don't know that, sorry.\n${CONTACT_MARKER}`,
      refused: false,
    });

    await expect(chat()).resolves.toEqual({
      reply: "I don't know that, sorry.",
      suggestContact: true,
    });
  });

  it.each([
    ["only the marker", CONTACT_MARKER],
    ["an empty answer", ""],
  ])("answers a fallback and suggests contact for %s", async (_case, text) => {
    complete.mockResolvedValue({ text, refused: false });

    const result = await chat();
    expect(result.suggestContact).toBe(true);
    expect(result.reply).not.toBe("");
    expect(result.reply).not.toContain(CONTACT_MARKER);
  });

  it("answers a generic reply and suggests contact when the model refuses", async () => {
    complete.mockResolvedValue({ text: "partial", refused: true });

    const result = await chat();
    expect(result.suggestContact).toBe(true);
    expect(result.reply).not.toContain("partial");
  });

  it("answers PRECONDITION_FAILED without counting quota when there is no provider", async () => {
    await expect(
      chatWithAssistant(null, "user_1", input, limiter),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(limiter.check("user_1").allowed).toBe(true);
    expect(limiter.check("user_1").allowed).toBe(true);
  });

  it("answers TOO_MANY_REQUESTS past the per-user quota without calling the model", async () => {
    complete.mockResolvedValue({ text: "ok", refused: false });
    await chat();
    await chat();
    complete.mockClear();

    await expect(chat()).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(complete).not.toHaveBeenCalled();
    // Other users keep their own quota.
    await expect(
      chatWithAssistant(provider, "user_2", input, limiter),
    ).resolves.toMatchObject({ reply: "ok" });
  });

  it("refunds the quota and logs no conversation text when the provider fails", async () => {
    complete.mockRejectedValue(
      new Error(`Upstream echoed: ${input.messages[0]!.content}`),
    );

    const error = await chat().then(
      () => {
        throw new Error("Expected the call to fail");
      },
      (e: unknown) => e as TRPCError,
    );
    expect(error).toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(error.message).not.toContain("publish");
    const logged = vi.mocked(console.warn).mock.calls.flat().join(" ");
    expect(logged).not.toContain("publish");

    // The failed call didn't use quota: two more calls still fit in the limit of 2.
    complete.mockResolvedValue({ text: "ok", refused: false });
    await chat();
    await expect(chat()).resolves.toMatchObject({ reply: "ok" });
  });
});
