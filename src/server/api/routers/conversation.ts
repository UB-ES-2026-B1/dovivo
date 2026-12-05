import {
  conversationIdSchema,
  conversationListSchema,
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
import { messageRateLimiter } from "~/server/services/rate-limit";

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
    .mutation(({ ctx, input }) =>
      replyToConversation(
        ctx.db,
        ctx.session.user.id,
        input,
        messageRateLimiter,
      ),
    ),
  markRead: protectedProcedure
    .input(conversationIdSchema)
    .mutation(({ ctx, input }) =>
      markConversationRead(ctx.db, ctx.session.user.id, input.conversationId),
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
