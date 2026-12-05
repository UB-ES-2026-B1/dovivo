import { Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import {
  type ConversationListParams,
  type ConversationMarkReadParams,
  type ConversationMessagesParams,
  type ConversationReplyParams,
} from "~/lib/validators/conversation";
import { type AppPrismaClient } from "~/server/db-omit";
import { advanceLastMessageAt } from "./conversations";
import { favouriteAvailability } from "./favourites";
import { propertyCardSelect, withPhotoUrls } from "./property-card";
import { type RateLimiter } from "./rate-limit";

const participantSelect = { name: true, image: true } as const;
const headerSelect = {
  id: true,
  interestedUserId: true,
  advertiser: { select: participantSelect },
  interestedUser: { select: participantSelect },
  property: {
    select: {
      id: true,
      title: true,
      status: true,
      deletedAt: true,
      images: propertyCardSelect.images,
    },
  },
} satisfies Prisma.ConversationSelect;

const participantFilter = (userId: string) => ({
  OR: [{ interestedUserId: userId }, { advertiserId: userId }],
});

function header(
  row: Prisma.ConversationGetPayload<{ select: typeof headerSelect }>,
  userId: string,
) {
  const { property } = row;
  const cover = property.images[0];
  const { name, image } =
    row.interestedUserId === userId ? row.advertiser : row.interestedUser;
  return {
    id: row.id,
    property: {
      id: property.id,
      title: property.title,
      cover: cover ? withPhotoUrls(cover) : null,
      availability: favouriteAvailability(property),
    },
    otherParticipant: { name, image },
  };
}

const messageOrder = [
  { createdAt: "desc" },
  { id: "desc" },
] satisfies Prisma.MessageOrderByWithRelationInput[];
const messageSelect = {
  id: true,
  senderId: true,
  body: true,
  createdAt: true,
  readAt: true,
} satisfies Prisma.MessageSelect;

export async function listConversations(
  db: AppPrismaClient,
  userId: string,
  { limit, cursor }: ConversationListParams,
) {
  // Keyset values, rather than a pointer to a row whose lastMessageAt can change between pages.
  const older: Prisma.ConversationWhereInput[] = [];
  if (cursor) {
    older.push({ lastMessageAt: cursor.lastMessageAt, id: { lt: cursor.id } });
    if (cursor.lastMessageAt) {
      older.push(
        { lastMessageAt: { lt: cursor.lastMessageAt } },
        { lastMessageAt: null },
      );
    }
  }
  const rows = await db.conversation.findMany({
    where: {
      ...participantFilter(userId),
      ...(cursor && { AND: { OR: older } }),
    },
    orderBy: [
      { lastMessageAt: { sort: "desc", nulls: "last" } },
      { id: "desc" },
    ],
    take: limit + 1,
    select: {
      ...headerSelect,
      lastMessageAt: true,
      messages: {
        select: { body: true, senderId: true },
        orderBy: messageOrder,
        take: 1,
      },
      _count: {
        select: {
          messages: { where: { senderId: { not: userId }, readAt: null } },
        },
      },
    },
  });
  const last = rows.length > limit ? rows[limit - 1] : undefined;
  return {
    items: rows.slice(0, limit).map((row) => {
      const latest = row.messages[0];
      return {
        ...header(row, userId),
        lastMessageAt: row.lastMessageAt,
        lastMessage: latest
          ? {
              senderId: latest.senderId,
              preview: Array.from(latest.body).slice(0, 120).join(""),
            }
          : null,
        unreadCount: row._count.messages,
      };
    }),
    nextCursor: last
      ? { lastMessageAt: last.lastMessageAt, id: last.id }
      : undefined,
  };
}

export async function conversationMessages(
  db: AppPrismaClient,
  userId: string,
  { conversationId, limit, cursor }: ConversationMessagesParams,
) {
  const row = await db.conversation.findFirst({
    where: { id: conversationId, ...participantFilter(userId) },
    select: headerSelect,
  });
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  // Bound the poll on Message itself using its (conversationId, createdAt) index.
  const rows = await db.message.findMany({
    where: {
      conversationId,
      ...(cursor && {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      }),
    },
    orderBy: messageOrder,
    take: limit + 1,
    select: messageSelect,
  });
  const oldest = rows.length > limit ? rows[limit - 1] : undefined;
  return {
    conversation: header(row, userId),
    items: rows.slice(0, limit).reverse(),
    nextCursor: oldest
      ? { createdAt: oldest.createdAt, id: oldest.id }
      : undefined,
  };
}

async function requireParticipant(
  db: AppPrismaClient,
  userId: string,
  conversationId: string,
) {
  const row = await db.conversation.findFirst({
    where: { id: conversationId, ...participantFilter(userId) },
    select: { interestedUserId: true, advertiserId: true },
  });
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  return row.interestedUserId === userId
    ? row.advertiserId
    : row.interestedUserId;
}

export async function markConversationRead(
  db: AppPrismaClient,
  userId: string,
  { conversationId, upToMessageId }: ConversationMarkReadParams,
) {
  const senderId = await requireParticipant(db, userId, conversationId);
  const where: Prisma.MessageWhereInput = {
    conversationId,
    senderId,
    readAt: null,
  };
  if (upToMessageId !== undefined) {
    const boundary = await db.message.findUnique({
      where: { id: upToMessageId, conversationId },
      select: { createdAt: true },
    });
    if (!boundary) throw new TRPCError({ code: "NOT_FOUND" });
    where.OR = [
      { createdAt: { lt: boundary.createdAt } },
      { createdAt: boundary.createdAt, id: { lte: upToMessageId } },
    ];
  }
  return db.message.updateMany({
    where,
    data: { readAt: new Date() },
  });
}

export async function replyToConversation(
  db: AppPrismaClient,
  userId: string,
  { conversationId, body }: ConversationReplyParams,
  limiter: Pick<RateLimiter, "check" | "refund">,
) {
  await requireParticipant(db, userId, conversationId);
  if (!limiter.check(userId).allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Too many messages. Please try again later.",
    });
  }
  let message: Prisma.MessageGetPayload<{ select: typeof messageSelect }>;
  try {
    message = await db.$transaction(async (tx) => {
      const saved = await tx.message.create({
        data: {
          conversation: {
            connect: { id: conversationId, ...participantFilter(userId) },
          },
          sender: { connect: { id: userId } },
          body,
        },
        select: messageSelect,
      });
      await advanceLastMessageAt(tx, conversationId, saved.createdAt);
      return saved;
    });
  } catch (error) {
    limiter.refund(userId);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2025" || error.code === "P2003")
    ) {
      throw new TRPCError({ code: "NOT_FOUND" });
    }
    throw error;
  }
  // US-23: notify the recipient here, after the transaction commits.
  return message;
}
