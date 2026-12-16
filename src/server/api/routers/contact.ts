import { TRPCError } from "@trpc/server";
import { after } from "next/server";

import { sendContactSchema } from "~/lib/validators/contact";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { notifyContactTeam } from "~/server/services/contact-email";
import { saveContactMessage } from "~/server/services/contact-messages";
import { contactRateLimiter } from "~/server/services/rate-limit";

export const contactRouter = createTRPCRouter({
  send: publicProcedure
    .input(sendContactSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user.id ?? null;
      const key =
        ctx.clientIp !== null
          ? `ip:${ctx.clientIp}`
          : userId !== null
            ? `user:${userId}`
            : null;
      if (key !== null && !contactRateLimiter.check(key).allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many contact messages. Please try again later.",
        });
      }
      const saved = await saveContactMessage(ctx.db, input, userId).catch(
        (error: unknown) => {
          if (key !== null) contactRateLimiter.refund(key);
          throw error;
        },
      );
      try {
        after(() => notifyContactTeam(saved.id, input));
      } catch {
        console.warn(
          `[contact.send] Could not schedule email for message ${saved.id}`,
        );
      }
      return saved;
    }),
});
