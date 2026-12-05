import { type PrismaClient } from "@prisma/client";
import { type Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCaller } from "~/server/api/root";
import { type EmailSender } from "~/server/services/email";
import {
  messageRateLimiter,
  MESSAGES_PER_USER_LIMIT,
} from "~/server/services/rate-limit";

/**
 * Conversation router access, validation and wiring (US-21 and US-22).
 */

const email = { send: vi.fn<EmailSender["send"]>() };

vi.mock("~/server/services/email", () => ({
  getEmailSender: () => email,
  getAppUrl: () => "https://dovivo.test",
}));

const tx = {
  conversation: { upsert: vi.fn(), update: vi.fn() },
  message: { create: vi.fn() },
};
const fakeDb = {
  conversation: { findFirst: vi.fn(), findMany: vi.fn() },
  message: { findMany: vi.fn(), updateMany: vi.fn() },
  property: { findUnique: vi.fn() },
  $transaction: vi.fn(),
};

const session = (id: string, name?: string): Session => ({
  user: { id, role: "USER", name },
  expires: new Date(Date.now() + 60_000).toISOString(),
});

const makeCaller = (s: Session | null = session("user_1", "Joan")) =>
  createCaller({
    db: fakeDb as unknown as PrismaClient,
    session: s,
    clientIp: null,
    headers: new Headers(),
  }).conversation;

const input = { propertyId: "prop_1", body: "Is it still available?" };

beforeEach(() => {
  vi.resetAllMocks();
  messageRateLimiter.reset();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  fakeDb.property.findUnique.mockResolvedValue({
    id: "prop_1",
    title: "Pis a Gràcia",
    status: "PUBLISHED",
    deletedAt: null,
    owner: {
      id: "owner_1",
      name: "Marta",
      image: null,
      email: "marta@example.com",
    },
  });
  fakeDb.$transaction.mockImplementation((run: (t: typeof tx) => unknown) =>
    run(tx),
  );
  tx.conversation.upsert.mockResolvedValue({ id: "conv_1" });
  tx.message.create.mockResolvedValue({
    id: "msg_1",
    body: input.body,
    createdAt: new Date(),
  });
  email.send.mockResolvedValue(undefined);
});

describe("conversation.start access", () => {
  it("UNAUTHORIZED without a session, without touching the database (US-21)", async () => {
    await expect(makeCaller(null).start(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(fakeDb.property.findUnique).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it("sends as the session's user, whatever else the input says", async () => {
    await makeCaller(session("user_7", "Joan")).start({
      ...input,
      senderId: "user_2",
      interestedUserId: "user_2",
    } as typeof input);

    expect(tx.conversation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          interestedUserId: "user_7",
        }) as unknown,
      }),
    );
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ senderId: "user_7" }) as unknown,
      }),
    );
  });

  it("FORBIDDEN on the user's own listing", async () => {
    await expect(
      makeCaller(session("owner_1")).start(input),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("emails the advertiser with the sender's name and the app's link", async () => {
    await makeCaller().start(input);

    const [sent] = email.send.mock.calls[0]!;
    expect(sent.to).toBe("marta@example.com");
    expect(sent.text).toContain("Joan sent you a message");
    expect(sent.text).toContain("https://dovivo.test/properties/prop_1");
  });
});

describe("conversation.start input", () => {
  it.each([
    ["an empty message", { ...input, body: "" }],
    ["a blank message", { ...input, body: "   " }],
    ["a too long message", { ...input, body: "a".repeat(2001) }],
    ["an empty listing id", { ...input, propertyId: "" }],
  ])(
    "refuses %s with BAD_REQUEST, without touching the database",
    async (_case, bad) => {
      await expect(makeCaller().start(bad)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      expect(fakeDb.property.findUnique).not.toHaveBeenCalled();
    },
  );
});

const chat = { conversationId: "conv_1" };
const reply = { ...chat, body: "  See you there  " };
const chatCalls = {
  messages: (caller: ReturnType<typeof makeCaller>) => caller.messages(chat),
  reply: (caller: ReturnType<typeof makeCaller>) => caller.reply(reply),
  markRead: (caller: ReturnType<typeof makeCaller>) => caller.markRead(chat),
};

describe("my chats access", () => {
  it.each(
    Object.entries({
      ...chatCalls,
      list: (caller: ReturnType<typeof makeCaller>) => caller.list({}),
    }),
  )("%s requires a session", async (_name, call) => {
    await expect(call(makeCaller(null))).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(fakeDb.conversation.findFirst).not.toHaveBeenCalled();
    expect(fakeDb.conversation.findMany).not.toHaveBeenCalled();
  });

  it.each(Object.entries(chatCalls))(
    "%s hides missing and other users' chats",
    async (_name, call) => {
      fakeDb.conversation.findFirst.mockResolvedValue(null);
      await expect(call(makeCaller())).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      const [query] = fakeDb.conversation.findFirst.mock.calls[0] as [
        { where: unknown },
      ];
      expect(query.where).toEqual({
        id: chat.conversationId,
        OR: [{ interestedUserId: "user_1" }, { advertiserId: "user_1" }],
      });
      expect(fakeDb.$transaction).not.toHaveBeenCalled();
      expect(fakeDb.message.findMany).not.toHaveBeenCalled();
      expect(fakeDb.message.updateMany).not.toHaveBeenCalled();
    },
  );

  it("rejects invalid page sizes, cursors and blank chat ids", async () => {
    const caller = makeCaller();
    for (const result of [
      () => caller.list({ limit: 51 }),
      () => caller.list({ cursor: { lastMessageAt: null, id: "" } }),
      () => caller.messages({ ...chat, limit: 0 }),
      () =>
        caller.messages({
          ...chat,
          cursor: { createdAt: new Date(NaN), id: "m" },
        }),
      () => caller.markRead({ conversationId: " " }),
    ])
      await expect(result()).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("conversation.reply", () => {
  beforeEach(() => {
    fakeDb.conversation.findFirst.mockResolvedValue({
      interestedUserId: "user_1",
      advertiserId: "owner_1",
    });
  });

  it.each(["", "  ", "a".repeat(2001)])(
    "rejects invalid message text",
    async (body) => {
      await expect(makeCaller().reply({ ...chat, body })).rejects.toMatchObject(
        { code: "BAD_REQUEST" },
      );
      expect(fakeDb.$transaction).not.toHaveBeenCalled();
    },
  );

  it("saves a trimmed reply and activity time in one transaction even for an unavailable listing", async () => {
    fakeDb.property.findUnique.mockResolvedValue(null);
    const caller = makeCaller(session("owner_1"));
    const message = {
      id: "m1",
      body: "See you there",
      createdAt: new Date(),
      senderId: "owner_1",
      readAt: null,
    };
    tx.message.create.mockResolvedValue(message);
    expect(await caller.reply(reply)).toEqual(message);
    expect(fakeDb.$transaction).toHaveBeenCalledTimes(1);
    const [update] = tx.conversation.update.mock.calls[0] as [
      { where: unknown; data: { lastMessageAt: Date } },
    ];
    expect(update.where).toEqual({
      id: chat.conversationId,
      OR: [{ interestedUserId: "owner_1" }, { advertiserId: "owner_1" }],
    });
    expect(update.data.lastMessageAt).toBeInstanceOf(Date);
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          ...chat,
          body: "See you there",
          senderId: "owner_1",
          createdAt: update.data.lastMessageAt,
        },
      }),
    );
    expect(fakeDb.property.findUnique).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it("shares the send quota with start and refunds an uncommitted reply", async () => {
    const caller = makeCaller();
    for (let i = 2; i < MESSAGES_PER_USER_LIMIT; i++)
      messageRateLimiter.check("user_1");
    await caller.start(input);
    tx.message.create.mockRejectedValueOnce(new Error("write failed"));
    await expect(caller.reply(reply)).rejects.toThrow("write failed");
    await caller.reply(reply);
    await expect(caller.reply(reply)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    await expect(caller.start(input)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(email.send).toHaveBeenCalledTimes(1);
  });
});
