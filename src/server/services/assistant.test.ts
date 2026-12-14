import { type TRPCError } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASSISTANT_SYSTEM_PROMPT,
  CONTACT_MARKER,
  chatWithAssistant,
} from "./assistant";
import { ASSISTANT_FAQ } from "./assistant-faq";
import { type AssistantProvider } from "./assistant-provider";
import { type PropertyCard } from "./property-card";
import { listPropertyCards, type PropertyListDb } from "./property-list";
import { createRateLimiter } from "./rate-limit";

const complete = vi.fn<AssistantProvider["complete"]>();
const provider: AssistantProvider = { complete };
const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
const input = {
  messages: [{ role: "user" as const, content: "How do I publish a home?" }],
};
// The search itself is tested in assistant-search.test.ts; here only what reaches the user.
vi.mock("./property-list", () => ({ listPropertyCards: vi.fn() }));
const db = {} as PropertyListDb;
const chat = () => chatWithAssistant(db, provider, "user_1", input, limiter);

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
      listings: [],
    });
    expect(complete).toHaveBeenCalledWith({
      system: ASSISTANT_SYSTEM_PROMPT,
      messages: input.messages,
      tools: [expect.objectContaining({ name: "search_listings" })],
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
      listings: [],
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
      chatWithAssistant(db, null, "user_1", input, limiter),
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
      chatWithAssistant(db, provider, "user_2", input, limiter),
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

  describe("with a search", () => {
    const flat = { id: "p1", title: "Cheap flat" } as PropertyCard;

    beforeEach(() => {
      vi.mocked(listPropertyCards).mockResolvedValue({
        items: [flat],
        nextCursor: undefined,
        total: 1,
      });
      complete.mockImplementation(async ({ tools }) => {
        await tools![0]!.run({ city: "Girona", maxPriceEuros: 800 });
        return { text: "The cheapest is in Girona.", refused: false };
      });
    });

    it("returns the listings the search found under the reply", async () => {
      await expect(chat()).resolves.toEqual({
        reply: "The cheapest is in Girona.",
        suggestContact: false,
        listings: [flat],
      });
      expect(listPropertyCards).toHaveBeenCalledWith(
        db,
        expect.objectContaining({ city: "Girona", maxPriceCents: 80000 }),
      );
    });

    it("still shows the listings if the model writes no text", async () => {
      complete.mockImplementation(async ({ tools }) => {
        await tools![0]!.run({ city: "Girona" });
        return { text: "", refused: false };
      });

      const result = await chat();
      expect(result.listings).toEqual([flat]);
      expect(result.reply).not.toBe("");
    });
  });
});
