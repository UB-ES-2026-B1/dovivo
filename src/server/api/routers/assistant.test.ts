import { type Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCaller } from "~/server/api/root";
import { type AppPrismaClient } from "~/server/db-omit";
import { getAssistantProvider } from "~/server/services/assistant-provider";
import { assistantRateLimiter } from "~/server/services/rate-limit";

vi.mock("~/server/services/assistant-provider", () => ({
  getAssistantProvider: vi.fn(),
}));

const complete = vi.fn();
const makeCaller = (session: Session | null) =>
  createCaller({
    db: {} as AppPrismaClient,
    session,
    clientIp: null,
    headers: new Headers(),
  }).assistant;
const session: Session = {
  user: { id: "user_1", role: "USER" },
  expires: new Date(Date.now() + 60_000).toISOString(),
};
const input = { messages: [{ role: "user" as const, content: "Hi" }] };

beforeEach(() => {
  vi.clearAllMocks();
  assistantRateLimiter.reset();
  vi.mocked(getAssistantProvider).mockReturnValue({ complete });
});

describe("assistant.chat", () => {
  it("requires a session", async () => {
    await expect(makeCaller(null).chat(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it("answers a signed-in user with the configured provider", async () => {
    complete.mockResolvedValue({ text: "Hello!", refused: false });

    await expect(makeCaller(session).chat(input)).resolves.toEqual({
      reply: "Hello!",
      suggestContact: false,
      listings: [],
    });
  });

  it("rejects an invalid conversation before calling the model", async () => {
    await expect(
      makeCaller(session).chat({ messages: [] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(complete).not.toHaveBeenCalled();
  });
});
