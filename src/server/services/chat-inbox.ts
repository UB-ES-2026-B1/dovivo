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

// Serialize unread transitions with other replies, markRead, and start's conversation upsert.
// The unread lookup must be a separate statement after the lock (Postgres READ COMMITTED).
async function lockParticipantConversation(
  tx: Pick<AppPrismaClient, "$queryRaw">,
  userId: string,
  conversationId: string,
) {
  const [row] = await tx.$queryRaw<
    { interestedUserId: string; advertiserId: string }[]
  >`SELECT "interestedUserId", "advertiserId" FROM "Conversation"
    WHERE id = ${conversationId} AND ("interestedUserId" = ${userId} OR "advertiserId" = ${userId})
    FOR NO KEY UPDATE`;
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  return row;
}

export async function markConversationRead(
  db: AppPrismaClient,
  userId: string,
  { conversationId, upToMessageId }: ConversationMarkReadParams,
) {
  return db.$transaction(async (tx) => {
    const { advertiserId, interestedUserId } =
      await lockParticipantConversation(tx, userId, conversationId);
    const senderId = advertiserId === userId ? interestedUserId : advertiserId;
    const where: Prisma.MessageWhereInput = {
      conversationId,
      senderId,
      readAt: null,
    };
    if (upToMessageId !== undefined) {
      const boundary = await tx.message.findUnique({
        where: { id: upToMessageId, conversationId },
        select: { createdAt: true },
      });
      if (!boundary) throw new TRPCError({ code: "NOT_FOUND" });
      where.OR = [
        { createdAt: { lt: boundary.createdAt } },
        { createdAt: boundary.createdAt, id: { lte: upToMessageId } },
      ];
    }
    return tx.message.updateMany({
      where,
      data: { readAt: new Date() },
    });
  });
}

/**
 * A recipient who read one of the sender's messages this recently has the chat open (the chat page
 * polls and marks messages read), so a reply doesn't need an email.
 */
export const RECENT_READ_MS = 5 * 60_000;

export async function replyToConversation(
  db: AppPrismaClient,
  userId: string,
  { conversationId, body }: ConversationReplyParams,
  limiter: Pick<RateLimiter, "check" | "refund">,
) {
  let reserved = false;
  try {
    return await db.$transaction(async (tx) => {
      const { advertiserId } = await lockParticipantConversation(
        tx,
        userId,
        conversationId,
      );
      if (!limiter.check(userId).allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many messages. Please try again later.",
        });
      }
      reserved = true;
      // No email if the recipient is already aware: an earlier message of the sender is still
      // unread (they got an email for it), or they read one in the last few minutes (chat open).
      const aware = await tx.message.findFirst({
        where: {
          conversationId,
          senderId: userId,
          OR: [
            { readAt: null },
            { readAt: { gte: new Date(Date.now() - RECENT_READ_MS) } },
          ],
        },
        select: { id: true },
      });
      const message = await tx.message.create({
        data: { conversationId, senderId: userId, body },
        select: messageSelect,
      });
      await advanceLastMessageAt(tx, conversationId, message.createdAt);
      if (aware) return { message, notification: null };

      const recipient =
        advertiserId === userId ? "interestedUser" : "advertiser";
      const emailOnly = { select: { email: true } } as const;
      const conversation = await tx.conversation.findUniqueOrThrow({
        where: { id: conversationId },
        select: {
          property: { select: { title: true } },
          advertiser: recipient === "advertiser" && emailOnly,
          interestedUser: recipient === "interestedUser" && emailOnly,
        },
      });
      const to = conversation[recipient].email;
      return {
        message,
        notification: to
          ? { to, listingTitle: conversation.property.title }
          : null,
      };
    });
  } catch (error) {
    if (reserved) limiter.refund(userId);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2025" || error.code === "P2003")
    ) {
      throw new TRPCError({ code: "NOT_FOUND" });
    }
    throw error;
  }
}
