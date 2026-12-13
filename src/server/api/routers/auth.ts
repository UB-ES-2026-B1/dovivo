import { TRPCError } from "@trpc/server";
import { after } from "next/server";

import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signUpSchema,
} from "~/lib/validators/auth";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { registerUser } from "~/server/services/auth";
import {
  issueResetToken,
  redeemResetToken,
} from "~/server/services/password-reset";
import { sendPasswordResetEmail } from "~/server/services/password-reset-email";
import {
  forgotPasswordLimiters,
  signUpRateLimiter,
} from "~/server/services/rate-limit";

/**
 * Email + password accounts. Signing in is not here: the frontend calls Auth.js
 * `signIn("credentials", ...)`, which runs `authorize` in `src/server/auth/config.ts`.
 */
export const authRouter = createTRPCRouter({
  /** Creates the account; the client then calls `signIn("credentials")` to start the session. */
  signUp: publicProcedure
    .input(signUpSchema)
    .mutation(async ({ ctx, input }) => {
      // Unknown IPs skip this limit instead of sharing one bucket (which anyone could exhaust).
      if (
        ctx.clientIp !== null &&
        !signUpRateLimiter.check(ctx.clientIp).allowed
      ) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many sign-up attempts. Please try again later.",
        });
      }

      return registerUser(ctx.db, input);
    }),

  forgotPassword: publicProcedure
    .input(forgotPasswordSchema)
    .mutation(async ({ ctx, input }) => {
      if (
        (ctx.clientIp !== null &&
          !forgotPasswordLimiters.perIp.check(ctx.clientIp).allowed) ||
        !forgotPasswordLimiters.perEmail.check(input.email).allowed
      ) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many recovery requests. Please try again later.",
        });
      }
      const delivery = await issueResetToken(ctx.db, input.email);
      // Keep SMTP latency out of the public response, even when delivery times out.
      if (delivery)
        after(() => sendPasswordResetEmail(delivery.to, delivery.token));
      return { ok: true };
    }),

  resetPassword: publicProcedure
    .input(resetPasswordSchema)
    .mutation(async ({ ctx, input }) => {
      await redeemResetToken(ctx.db, input);
      return { ok: true };
    }),
});
