import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type AppPrismaClient } from "~/server/db-omit";
import {
  conversationMessages,
  listConversations,
  markConversationRead,
  replyToConversation,
} from "./chat-inbox";
import { createRateLimiter } from "./rate-limit";

const fake = {
  conversation: { findMany: vi.fn(), findFirst: vi.fn() },
  message: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
};
const db = fake as unknown as AppPrismaClient;
const at = new Date("2026-10-10T09:00:00Z");
const buyer = {
  name: "Joan",
  image: null,
  email: "private@example.com",
  phone: "private",
};
const advertiser = { ...buyer, name: "Marta", image: "avatar.jpg" };
const cover = {
  url: "https://example.com/cover.jpg",
  thumbnailUrl: null,
  alt: null,
  width: 120,
  height: 100,
};
const row = {
  id: "c2",
  interestedUserId: "buyer",
  interestedUser: buyer,
  advertiser,
  property: {
    id: "p1",
    title: "Pis",
    deletedAt: at,
    status: "PUBLISHED",
    images: [cover],
  },
  lastMessageAt: at,
  messages: [{ body: "🏡".repeat(121), senderId: "owner" }],
  _count: { messages: 2 },
};
const scope = (id: string) => ({
  OR: [{ interestedUserId: id }, { advertiserId: id }],
});
const incoming = {
  id: "m2",
  senderId: "buyer",
  body: "Hello",
  createdAt: at,
  readAt: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  fake.$transaction.mockImplementation((run: (t: typeof fake) => unknown) =>
    run(fake),
  );
  fake.$queryRaw.mockResolvedValue([
    { interestedUserId: "buyer", advertiserId: "owner" },
  ]);
});

describe("listConversations", () => {
  it("scopes the sorted inbox to both roles and loads previews and incoming unread counts together", async () => {
    fake.conversation.findMany.mockResolvedValue([
      row,
      {
        ...row,
        id: "c1",
        interestedUserId: "other",
        messages: [],
        lastMessageAt: null,
        property: {
          ...row.property,
          images: [],
          deletedAt: null,
          status: "RESERVED",
        },
        _count: { messages: 0 },
      },
    ]);
    const page = await listConversations(db, "buyer", { limit: 2 });
    expect(fake.conversation.findMany).toHaveBeenCalledTimes(1);
    const [query] = fake.conversation.findMany.mock.calls[0] as [
      Prisma.ConversationFindManyArgs,
    ];
    expect(query.where).toEqual(scope("buyer"));
    expect(query.orderBy).toEqual([
      { lastMessageAt: { sort: "desc", nulls: "last" } },
      { id: "desc" },
    ]);
    expect(query.select?._count).toEqual({
      select: {
        messages: { where: { senderId: { not: "buyer" }, readAt: null } },
      },
    });
    expect(query.select?.messages).toEqual({
      select: { body: true, senderId: true },
      take: 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    expect(query.select?.advertiser).toEqual({
      select: { name: true, image: true },
    });
    expect(query.select?.interestedUser).toEqual(query.select?.advertiser);
    expect(page.items[0]).toEqual({
      id: "c2",
      property: { id: "p1", title: "Pis", availability: "UNAVAILABLE", cover },
      otherParticipant: { name: "Marta", image: "avatar.jpg" },
      lastMessageAt: at,
      lastMessage: { senderId: "owner", preview: "🏡".repeat(120) },
      unreadCount: 2,
    });
    expect(page.items[1]).toMatchObject({
      otherParticipant: { name: "Joan", image: null },
      lastMessage: null,
      unreadCount: 0,
      property: { cover: null, availability: "RESERVED" },
    });
    expect(page.nextCursor).toBeUndefined();
  });

  it.each([at, null])(
    "resumes after the last visible inbox row, including tied and null dates (%s)",
    async (lastMessageAt) => {
      fake.conversation.findMany
        .mockResolvedValueOnce([
          { ...row, lastMessageAt },
          { ...row, id: "c1" },
        ])
        .mockResolvedValueOnce([]);
      const first = await listConversations(db, "buyer", { limit: 1 });
      expect(first.items).toHaveLength(1);
      expect(first.nextCursor).toEqual({ lastMessageAt, id: "c2" });
      const end = await listConversations(db, "buyer", {
        limit: 1,
        cursor: first.nextCursor,
      });
      const [query] = fake.conversation.findMany.mock.calls[1] as [
        Prisma.ConversationFindManyArgs,
      ];
      expect(query.take).toBe(2);
      expect(query.where).toEqual({
        ...scope("buyer"),
        AND: {
          OR: [
            { lastMessageAt, id: { lt: "c2" } },
            ...(lastMessageAt
              ? [{ lastMessageAt: { lt: at } }, { lastMessageAt: null }]
              : []),
          ],
        },
      });
      expect(end).toEqual({ items: [], nextCursor: undefined });
    },
  );
});

it("polls a bounded latest page in chronological order and pages backwards across ties", async () => {
  fake.conversation.findFirst.mockResolvedValue(row);
  const newest = { ...incoming, id: "m3", senderId: "owner", readAt: at };
  const oldest = { ...incoming, id: "m1" };
  fake.message.findMany
    .mockResolvedValueOnce([newest, incoming, oldest])
    .mockResolvedValueOnce([oldest]);
  const input = { conversationId: row.id, limit: 2 };
  const first = await conversationMessages(db, "owner", input);
  expect(first.conversation).toEqual({
    id: row.id,
    otherParticipant: { name: "Joan", image: null },
    property: { id: "p1", title: "Pis", availability: "UNAVAILABLE", cover },
  });
  expect(first.items).toEqual([incoming, newest]);
  expect(first.nextCursor).toEqual({ createdAt: at, id: "m2" });
  const second = await conversationMessages(db, "owner", {
    ...input,
    cursor: first.nextCursor,
  });
  expect(second.items).toEqual([oldest]);
  expect(second.nextCursor).toBeUndefined();
  const [query] = fake.message.findMany.mock.calls[0] as [
    Prisma.MessageFindManyArgs,
  ];
  expect(query).toEqual({
    where: { conversationId: row.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 3,
    select: {
      id: true,
      senderId: true,
      body: true,
      createdAt: true,
      readAt: true,
    },
  });
  const [older] = fake.message.findMany.mock.calls[1] as [
    Prisma.MessageFindManyArgs,
  ];
  expect(older.where).toEqual({
    conversationId: row.id,
    OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: "m2" } }],
  });
  expect(fake.message.updateMany).not.toHaveBeenCalled();
});

it.each([
  ["buyer", "owner"],
  ["owner", "buyer"],
])("marks only incoming unread messages once for %s", async (userId, other) => {
  const messages = [
    incoming,
    { ...incoming, senderId: "owner" },
    { ...incoming, senderId: other, readAt: at },
  ].map((m) => ({ ...m, conversationId: "c2" }));
  messages.push({
    ...messages[0]!,
    senderId: other,
    conversationId: "another",
  });
  fake.message.updateMany.mockImplementation(
    ({
      where,
      data,
    }: {
      where: { conversationId: string; senderId: string; readAt: null };
      data: { readAt: Date };
    }) => {
      expect(where).toEqual({
        conversationId: "c2",
        senderId: other,
        readAt: null,
      });
      expect(data.readAt).toBeInstanceOf(Date);
      const matches = messages.filter(
        (m) =>
          m.conversationId === where.conversationId &&
          m.senderId === where.senderId &&
          m.readAt === where.readAt,
      );
      matches.forEach((m) => {
        m.readAt = data.readAt;
      });
      return Promise.resolve({ count: matches.length });
    },
  );
  expect(
    await markConversationRead(db, userId, { conversationId: "c2" }),
  ).toEqual({ count: 1 });
  expect(
    await markConversationRead(db, userId, { conversationId: "c2" }),
  ).toEqual({ count: 0 });
  expect(fake.message.findUnique).not.toHaveBeenCalled();
  expect(messages.find((m) => m.senderId === userId)?.readAt).toBeNull();
  expect(messages[2]?.readAt).toBe(at);
  expect(messages[3]?.readAt).toBeNull();
});

describe("markRead through the displayed message", () => {
  const input = { conversationId: "c2", upToMessageId: "m2" };

  it("limits the incoming unread update to the displayed timestamp and inclusive id", async () => {
    fake.message.findUnique.mockResolvedValue({ createdAt: at });
    await markConversationRead(db, "owner", input);
    // The last displayed message may be outgoing; only the update filters on the sender.
    expect(fake.message.findUnique).toHaveBeenCalledWith({
      where: { id: "m2", conversationId: "c2" },
      select: { createdAt: true },
    });
    const [update] = fake.message.updateMany.mock.calls[0] as [
      Prisma.MessageUpdateManyArgs,
    ];
    expect(update.where).toEqual({
      conversationId: "c2",
      senderId: "buyer",
      readAt: null,
      OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lte: "m2" } }],
    });
  });

  it("does not mark anything when the boundary is missing or belongs to another chat", async () => {
    fake.message.findUnique.mockImplementation(
      ({ where }: { where: { id: string; conversationId: string } }) => {
        return where.id === "m2" && where.conversationId === "another"
          ? { createdAt: at }
          : null;
      },
    );
    for (const id of ["m2", "missing"]) {
      await expect(
        markConversationRead(db, "owner", { ...input, upToMessageId: id }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(fake.message.updateMany).not.toHaveBeenCalled();
  });
});

describe("replyToConversation", () => {
  const input = { conversationId: "c2", body: "Hello" };
  const tx = {
    $queryRaw: fake.$queryRaw,
    message: { create: vi.fn(), findFirst: vi.fn() },
    conversation: { updateMany: vi.fn() },
  };
  const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
  const reply = () => replyToConversation(db, "buyer", input, limiter);
  beforeEach(() => {
    limiter.reset();
    tx.message.findFirst.mockResolvedValue({ id: "pending" });
    tx.message.create.mockResolvedValue(incoming);
    fake.$transaction.mockImplementation((run: (t: typeof tx) => unknown) =>
      run(tx),
    );
  });

  it("advances null or older activity but preserves a newer committed reply", async () => {
    let activity: Date | null = null;
    tx.conversation.updateMany.mockImplementation(
      ({
        where,
        data,
      }: {
        where: {
          id: string;
          OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: Date } }];
        };
        data: { lastMessageAt: Date };
      }) => {
        expect(where.id).toBe(input.conversationId);
        if (
          activity === where.OR[0].lastMessageAt ||
          (activity && activity < where.OR[1].lastMessageAt.lt)
        ) {
          activity = data.lastMessageAt;
        }
      },
    );
    const newer = new Date(at.getTime() + 2);
    const delayed = new Date(at.getTime() + 1);
    for (const createdAt of [at, newer, delayed]) {
      const saved = { ...incoming, createdAt };
      tx.message.create.mockResolvedValueOnce(saved);
      expect(await reply()).toEqual({ message: saved, notification: null });
      expect(activity).toEqual(createdAt === delayed ? newer : createdAt);
    }
    expect(fake.$transaction).toHaveBeenCalledTimes(3);
    await expect(reply()).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(tx.message.create).toHaveBeenCalledTimes(3);
  });

  it.each(["P2025", "P2003"])(
    "returns NOT_FOUND and refunds a reply if its conversation disappears (%s)",
    async (code) => {
      limiter.check("buyer");
      limiter.check("buyer");
      tx.message.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("Conversation deleted", {
          code,
          clientVersion: "6",
        }),
      );
      await expect(reply()).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(tx.conversation.updateMany).not.toHaveBeenCalled();
      expect(await reply()).toEqual({ message: incoming, notification: null });
      await expect(reply()).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
      });
    },
  );

  it("refunds and propagates other transaction failures", async () => {
    const error = new Error("commit failed");
    fake.$transaction.mockImplementationOnce(
      async (run: (t: typeof tx) => Promise<unknown>) => {
        await run(tx);
        throw error;
      },
    );
    await expect(reply()).rejects.toBe(error);
    for (let i = 0; i < 3; i++)
      expect(limiter.check("buyer").allowed).toBe(true);
  });
});
