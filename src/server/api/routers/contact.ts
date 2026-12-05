import { TRPCError } from "@trpc/server";

import { sendContactSchema } from "~/lib/validators/contact";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { notifyContactTeam } from "~/server/services/contact-email";
import { contactRateLimiter } from "~/server/services/rate-limit";

export const contactRouter = createTRPCRouter({
  send: publicProcedure
    .input(sendContactSchema)
    .mutation(async ({ ctx, input }) => {
      if (
        ctx.clientIp !== null &&
        !contactRateLimiter.check(ctx.clientIp).allowed
      ) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many contact messages. Please try again later.",
        });
      }
      const saved = await ctx.db.contactMessage.create({
        data: {
          ...input,
          userId: ctx.session?.user.id ?? null,
          status: "OPEN",
        },
        select: { id: true },
      });
      await notifyContactTeam(saved.id, input);
      return saved;
    }),
});
