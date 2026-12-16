import { after } from "next/server";

import {
  conversationListSchema,
  conversationMarkReadSchema,
  conversationMessagesSchema,
  conversationReplySchema,
  startConversationSchema,
} from "~/lib/validators/conversation";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import {
  conversationMessages,
  listConversations,
  markConversationRead,
  replyToConversation,
} from "~/server/services/chat-inbox";
import { startConversation } from "~/server/services/conversations";
import { getAppUrl, getEmailSender } from "~/server/services/email";
import {
  messageRateLimiter,
  replyRateLimiter,
} from "~/server/services/rate-limit";
import { sendReplyEmail } from "~/server/services/reply-email";

/**
 * Chat between an interested user and a listing's advertiser (contract §7, ADR 0003).
 */
export const conversationRouter = createTRPCRouter({
  list: protectedProcedure
    .input(conversationListSchema)
    .query(({ ctx, input }) =>
      listConversations(ctx.db, ctx.session.user.id, input),
    ),
  messages: protectedProcedure
    .input(conversationMessagesSchema)
    .query(({ ctx, input }) =>
      conversationMessages(ctx.db, ctx.session.user.id, input),
    ),
  reply: protectedProcedure
    .input(conversationReplySchema)
    .mutation(async ({ ctx, input }) => {
      const { message, notification } = await replyToConversation(
        ctx.db,
        ctx.session.user.id,
        input,
        replyRateLimiter,
      );
      if (notification) {
        try {
          after(() =>
            sendReplyEmail(notification.to, {
              conversationId: input.conversationId,
              body: message.body,
              senderName: ctx.session.user.name ?? null,
              listingTitle: notification.listingTitle,
            }),
          );
        } catch {
          console.warn(
            `[conversation.reply] Could not schedule email for conversation ${input.conversationId}`,
          );
        }
      }
      return message;
    }),
  markRead: protectedProcedure
    .input(conversationMarkReadSchema)
    .mutation(({ ctx, input }) =>
      markConversationRead(ctx.db, ctx.session.user.id, input),
    ),
  /**
   * Sends a message to the listing's advertiser and emails them. Creates the conversation if it
   * doesn't exist. `NOT_FOUND` if the user can't open the listing, `FORBIDDEN` for their own.
   */
  start: protectedProcedure
    .input(startConversationSchema)
    .mutation(({ ctx, input }) =>
      startConversation(
        ctx.db,
        { id: ctx.session.user.id, name: ctx.session.user.name ?? null },
        input,
        {
          email: getEmailSender(),
          appUrl: getAppUrl(),
          rateLimiter: messageRateLimiter,
        },
      ),
    ),
});
