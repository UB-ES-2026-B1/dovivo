import { type PrismaClient } from "@prisma/client";
import { type Session } from "next-auth";
import type * as NextServer from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCaller } from "~/server/api/root";
import { getEmailSender, type EmailSender } from "~/server/services/email";
import { RECENT_READ_MS } from "~/server/services/chat-inbox";
import {
  messageRateLimiter,
  replyRateLimiter,
} from "~/server/services/rate-limit";

/**
 * Conversation router access, validation and wiring (US-21 and US-22).
 */

const email = { send: vi.fn<EmailSender["send"]>() };

vi.mock("~/server/services/email", () => ({
  getEmailSender: vi.fn(),
  getAppUrl: () => "https://dovivo.test",
}));
const afterResponse = vi.hoisted(() =>
  vi.fn<(work: () => Promise<void>) => void>(),
);
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: afterResponse,
}));

const tx = {
  conversation: {
    upsert: vi.fn(),
    updateMany: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  },
  $queryRaw: vi.fn(),
  message: {
    create: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
  },
};
const fakeDb = {
  conversation: { findFirst: vi.fn(), findMany: vi.fn() },
  message: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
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
  vi.mocked(getEmailSender).mockReturnValue(email);
  tx.$queryRaw.mockResolvedValue([
    { interestedUserId: "user_1", advertiserId: "owner_1" },
  ]);
  tx.message.findFirst.mockResolvedValue({ id: "pending" });
  messageRateLimiter.reset();
  replyRateLimiter.reset();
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
      tx.$queryRaw.mockResolvedValue([]);
      await expect(call(makeCaller())).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      if (_name === "messages") {
        const [query] = fakeDb.conversation.findFirst.mock.calls[0] as [
          { where: unknown },
        ];
        expect(query.where).toEqual({
          id: chat.conversationId,
          OR: [{ interestedUserId: "user_1" }, { advertiserId: "user_1" }],
        });
        expect(fakeDb.$transaction).not.toHaveBeenCalled();
      } else {
        expect(tx.$queryRaw).toHaveBeenCalledWith(
          expect.anything(),
          chat.conversationId,
          "user_1",
          "user_1",
        );
        expect(tx.message.create).not.toHaveBeenCalled();
        expect(tx.message.updateMany).not.toHaveBeenCalled();
      }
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
      () => caller.markRead({ ...chat, upToMessageId: " " }),
    ])
      await expect(result()).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("passes the displayed message id to markRead", async () => {
    tx.message.findUnique.mockResolvedValue(null);
    await expect(
      makeCaller().markRead({ ...chat, upToMessageId: "missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(tx.message.updateMany).not.toHaveBeenCalled();
  });
});

describe("conversation.reply", () => {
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
    expect(tx.conversation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { lastMessageAt: message.createdAt },
      }),
    );
    expect(tx.message.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          conversationId: chat.conversationId,
          body: "See you there",
          senderId: "owner_1",
        },
      }),
    );
    expect(fakeDb.property.findUnique).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it("allows 120 replies per user without consuming the 20 email contacts", async () => {
    const caller = makeCaller();
    for (let i = 1; i < 120; i++) replyRateLimiter.check("user_1");
    await caller.reply(reply);
    await expect(caller.reply(reply)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    for (let i = 1; i < 20; i++) messageRateLimiter.check("user_1");
    await caller.start(input);
    await expect(caller.start(input)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(email.send).toHaveBeenCalledTimes(1);
  });

  it("still allows a reply after exhausting the start quota", async () => {
    for (let i = 0; i < 20; i++) messageRateLimiter.check("user_1");
    await makeCaller().reply(reply);
    expect(tx.message.create).toHaveBeenCalledOnce();
    expect(email.send).not.toHaveBeenCalled();
  });
});

describe("reply notifications", () => {
  const saved = {
    id: "m1",
    body: "See you there",
    createdAt: new Date(),
    senderId: "user_1",
    readAt: null,
  };
  const property = { title: "Pis a Gràcia" };
  const to = "recipient@example.test";
  beforeEach(() => {
    tx.message.findFirst.mockResolvedValue(null);
    tx.message.create.mockResolvedValue(saved);
    tx.conversation.findUniqueOrThrow.mockResolvedValue({
      property,
      advertiser: { email: to },
    });
  });

  it.each([
    ["user_1", "advertiser"],
    ["owner_1", "interestedUser"],
  ])(
    "defers the first unread email from %s to the other participant",
    async (senderId, recipient) => {
      const message = { ...saved, senderId };
      tx.message.create.mockResolvedValue(message);
      tx.conversation.findUniqueOrThrow.mockResolvedValue({
        property,
        [recipient]: { email: to },
      });
      expect(await makeCaller(session(senderId, "Joan")).reply(reply)).toEqual(
        message,
      );
      expect(tx.message.findFirst).toHaveBeenNthCalledWith(1, {
        where: { ...chat, senderId, readAt: { not: null } },
        orderBy: { readAt: "desc" },
        select: { readAt: true },
      });
      expect(tx.message.findFirst).toHaveBeenNthCalledWith(2, {
        where: { ...chat, senderId, readAt: null, id: { not: message.id } },
        select: { id: true },
      });
      expect(tx.conversation.findUniqueOrThrow).toHaveBeenCalledWith({
        where: { id: chat.conversationId },
        select: {
          property: { select: { title: true } },
          [recipient]: { select: { email: true } },
          [recipient === "advertiser" ? "interestedUser" : "advertiser"]: false,
        },
      });
      expect(email.send).not.toHaveBeenCalled();
      expect(afterResponse).toHaveBeenCalledOnce();
      await afterResponse.mock.calls[0]![0]();
      const [mail] = email.send.mock.calls[0]!;
      expect(mail.to).toBe(to);
      for (const value of [
        "Joan",
        property.title,
        message.body,
        "https://dovivo.test/chats/conv_1",
      ]) {
        expect(mail.text).toContain(value);
        expect(mail.html).toContain(value);
      }
    },
  );

  /**
   * Fakes the sender's messages in this chat for the two queries `reply` makes (last read, and an
   * unread message sent after the quiet period) and `markRead`. Uses fake `Date` timers.
   */
  function fakeChatHistory() {
    const sent: { id: string; createdAt: Date; readAt: Date | null }[] = [];
    type Where = {
      readAt: null | { not: null };
      id?: { not: string };
      createdAt?: { gte: Date };
    };
    tx.message.findFirst.mockImplementation(({ where }: { where: Where }) => {
      if (where.readAt !== null) {
        const reads = sent.flatMap(({ readAt }) => (readAt ? [readAt] : []));
        if (reads.length === 0) return null;
        return { readAt: new Date(Math.max(...reads.map(Number))) };
      }
      const hit = sent.find(
        ({ id, createdAt, readAt }) =>
          readAt === null &&
          id !== where.id?.not &&
          (!where.createdAt || createdAt >= where.createdAt.gte),
      );
      return hit ? { id: hit.id } : null;
    });
    tx.message.create.mockImplementation(() => {
      const message = {
        ...saved,
        id: `m${sent.length + 1}`,
        createdAt: new Date(),
      };
      sent.push({ id: message.id, createdAt: message.createdAt, readAt: null });
      return message;
    });
    tx.message.updateMany.mockImplementation(
      ({ where }: { where: unknown }) => {
        expect(where).toEqual({
          ...chat,
          senderId: saved.senderId,
          readAt: null,
        });
        const unread = sent.filter(({ readAt }) => readAt === null);
        for (const message of unread) message.readAt = new Date();
        return { count: unread.length };
      },
    );
  }

  it("emails again only once the recipient has read everything and left the chat", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      fakeChatHistory();
      const sender = makeCaller();
      const recipient = makeCaller(session("owner_1"));

      await sender.reply(reply); // nothing pending: email
      await sender.reply(reply); // the first one is still unread: no email
      expect(afterResponse).toHaveBeenCalledOnce();

      expect(await recipient.markRead(chat)).toEqual({ count: 2 });
      vi.advanceTimersByTime(60_000);
      await sender.reply(reply); // read a minute ago, the chat is open: no email
      expect(afterResponse).toHaveBeenCalledOnce();

      await recipient.markRead(chat);
      vi.advanceTimersByTime(RECENT_READ_MS);
      await sender.reply(reply); // everything read and nothing for 5 minutes: email
      expect(afterResponse).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("emails a reply sent after the recipient left, even if one sent while the chat was open is unread (#169)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      fakeChatHistory();
      const sender = makeCaller();
      const recipient = makeCaller(session("owner_1"));

      vi.setSystemTime(new Date("2026-12-15T09:58:00Z"));
      await sender.reply(reply); // email
      vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
      await recipient.markRead(chat); // reads it at 10:00 and closes the chat
      expect(afterResponse).toHaveBeenCalledOnce();

      vi.setSystemTime(new Date("2026-12-15T10:02:00Z"));
      await sender.reply(reply); // read 2 minutes ago, the chat may still be open: no email
      expect(afterResponse).toHaveBeenCalledOnce();

      vi.setSystemTime(new Date("2026-12-15T10:30:00Z"));
      await sender.reply(reply); // the 10:02 one is unread but never got an email: email
      expect(afterResponse).toHaveBeenCalledTimes(2);

      vi.setSystemTime(new Date("2026-12-15T10:31:00Z"));
      await sender.reply(reply); // the 10:30 email is still unanswered: no email
      vi.setSystemTime(new Date("2026-12-15T11:30:00Z"));
      await sender.reply(reply); // still unanswered, however long it waits: no email
      expect(afterResponse).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't email while both participants have the chat open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      fakeChatHistory();
      const sender = makeCaller();
      const recipient = makeCaller(session("owner_1"));

      await sender.reply(reply); // first message of the chat: email
      for (let i = 0; i < 3; i++) {
        vi.advanceTimersByTime(5_000); // the chat page polls and marks messages read
        await recipient.markRead(chat);
        vi.advanceTimersByTime(25_000);
        await sender.reply(reply);
      }
      expect(afterResponse).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("silently skips a recipient without an email address", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    tx.conversation.findUniqueOrThrow.mockResolvedValue({
      property,
      advertiser: { email: null },
    });
    expect(await makeCaller().reply(reply)).toEqual(saved);
    expect(afterResponse).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["missing SMTP", "failed send", "failed scheduling"])(
    "logs %s without failing the reply",
    async (failure) => {
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      if (failure === "missing SMTP")
        vi.mocked(getEmailSender).mockReturnValue(null);
      if (failure === "failed send")
        email.send.mockRejectedValue(new Error(to));
      if (failure === "failed scheduling")
        afterResponse.mockImplementationOnce(() => {
          throw new Error(to);
        });
      expect(await makeCaller().reply(reply)).toEqual(saved);
      expect(afterResponse).toHaveBeenCalledOnce();
      if (failure !== "failed scheduling")
        await afterResponse.mock.calls[0]![0]();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(chat.conversationId),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain(to);
    },
  );

  it("never schedules an email if the commit fails", async () => {
    fakeDb.$transaction.mockImplementationOnce(
      async (run: (t: typeof tx) => Promise<unknown>) => {
        await run(tx);
        expect(afterResponse).not.toHaveBeenCalled();
        throw new Error("commit failed");
      },
    );
    await expect(makeCaller().reply(reply)).rejects.toThrow("commit failed");
    expect(afterResponse).not.toHaveBeenCalled();
  });
});
