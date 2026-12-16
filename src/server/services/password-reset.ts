import { createHash, randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";

import {
  RESET_LINK_TTL_MINUTES,
  signInSchema,
  type ResetPasswordInput,
} from "~/lib/validators/auth";
import { type AppPrismaClient } from "~/server/db-omit";
import { hashPassword } from "~/server/services/auth";
import { signInLimiters } from "~/server/services/rate-limit";

const TOKEN_TTL_MS = RESET_LINK_TTL_MINUTES * 60 * 1000;
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const invalidToken = () =>
  new TRPCError({
    code: "BAD_REQUEST",
    message: "Invalid or expired reset link.",
  });

export async function issueResetToken(db: AppPrismaClient, email: string) {
  // Do the random generation, hashing and transactional lookup for every address.
  const token = randomBytes(32).toString("base64url");
  const tokenHash = digest(token);
  return db.$transaction(async (tx) => {
    // Both issuance and redemption lock the same parent row before changing tokens.
    // Locking token rows alone would not serialize two first requests (no rows yet).
    const [user] = await tx.$queryRaw<{ id: string; email: string }[]>`
      SELECT id, email::text AS email FROM "User"
      WHERE email = ${email}::citext AND "passwordHash" IS NOT NULL
        AND "blockedAt" IS NULL FOR UPDATE`;
    if (!user) return null;

    await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      },
    });
    return { to: user.email, token };
  });
}

export async function redeemResetToken(
  db: AppPrismaClient,
  { token, password }: ResetPasswordInput,
) {
  const tokenHash = digest(token);
  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { userId: true, expiresAt: true },
  });
  if (!record || record.expiresAt.getTime() <= Date.now()) throw invalidToken();

  // Keep slow bcrypt outside the lock and only run it for a plausible token.
  const passwordHash = await hashPassword(password);
  const { userId } = record;
  const email = await db.$transaction(async (tx) => {
    // The account may have been blocked since the email was sent.
    const [user] = await tx.$queryRaw<{ email: string | null }[]>`
      SELECT email::text AS email FROM "User"
      WHERE id = ${userId} AND "blockedAt" IS NULL FOR UPDATE`;
    if (!user) throw invalidToken();
    // The link may have expired, been replaced or been redeemed while bcrypt ran.
    const claimed = await tx.passwordResetToken.deleteMany({
      where: { tokenHash, userId, expiresAt: { gt: new Date() } },
    });
    if (!claimed.count) throw invalidToken();
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    return user.email;
  });

  // Only release the sign-in lockout once the new password is committed.
  const key = signInSchema.shape.email.safeParse(email);
  if (key.success) signInLimiters.perEmail.resetKey(key.data);
}
