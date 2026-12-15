import { assistantChatSchema } from "~/lib/validators/assistant";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { chatWithAssistant } from "~/server/services/assistant";
import { getAssistantProvider } from "~/server/services/assistant-provider";
import { assistantRateLimiter } from "~/server/services/rate-limit";

/** Help chatbot (US-24, ADR 0003): answers from the FAQ, signed-in users only. */
export const assistantRouter = createTRPCRouter({
  chat: protectedProcedure
    .input(assistantChatSchema)
    .mutation(({ ctx, input }) =>
      chatWithAssistant(
        ctx.db,
        getAssistantProvider(),
        ctx.session.user.id,
        input,
        assistantRateLimiter,
      ),
    ),
});
