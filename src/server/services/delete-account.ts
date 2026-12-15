import { TRPCError } from "@trpc/server";

import { type AppPrismaClient } from "~/server/db-omit";
import { isPublishedKeyOf } from "~/server/services/photo-keys";
import {
  getPhotoStorage,
  PHOTO_IO_TIMEOUT_MS,
  PHOTO_TRANSACTION_TIMEOUT_MS,
} from "~/server/services/photo-storage";

/** US-07: keep the database (including all retry keys) intact until storage succeeds. */
export async function deleteAccount(db: AppPrismaClient, userId: string) {
  await db.$transaction(
    async (tx) => {
      const deadline = AbortSignal.timeout(PHOTO_IO_TIMEOUT_MS);
      // Block concurrent deletes and new FK references (listings, contacts, reports).
      const [user] = await tx.$queryRaw<{ email: string | null }[]>`
        SELECT email::text AS email FROM "User"
        WHERE id = ${userId} AND "blockedAt" IS NULL FOR UPDATE`;
      if (!user) throw new TRPCError({ code: "UNAUTHORIZED" });

      // Same lock as photos.confirm. Read in a separate statement so we also see a
      // confirmation that committed while we waited. Include drafts and soft deletes.
      await tx.$queryRaw`
        SELECT 1 FROM "Property" WHERE "ownerId" = ${userId} ORDER BY id FOR UPDATE`;
      const images = await tx.propertyImage.findMany({
        where: { property: { ownerId: userId } },
        select: { propertyId: true, url: true, thumbnailUrl: true },
      });
      const keys = new Set<string>();
      for (const { propertyId, url, thumbnailUrl } of images) {
        for (const key of [url, thumbnailUrl]) {
          if (key && isPublishedKeyOf(propertyId, key)) keys.add(key);
        }
      }

      // SetNull preserves the incident and moderation history. Clear authored free
      // text as well as contact fields before the foreign keys disappear.
      await tx.contactMessage.updateMany({
        where: { userId },
        data: { name: "", email: "", subject: "", message: "" },
      });
      await tx.report.updateMany({
        where: { reporterId: userId },
        data: { details: null },
      });
      await tx.report.updateMany({
        where: { resolvedById: userId },
        data: { resolutionNote: null },
      });
      // Auth.js verification tokens have no FK. Match User.email's exact citext
      // semantics, including addresses containing literal '%' or '_'.
      if (user.email) {
        await tx.$executeRaw`
          DELETE FROM "VerificationToken" WHERE identifier::citext = ${user.email}::citext`;
      }
      await tx.user.delete({ where: { id: userId }, select: { id: true } });

      // Stage the cascade first, then perform the irreversible operation last.
      // Even a partial failure rolls back the transaction; missing files are safe to retry.
      if (keys.size === 0) return;
      try {
        const storage = getPhotoStorage();
        if (!storage) throw new Error("Photo storage is not configured.");
        await storage.remove([...keys], deadline);
      } catch (cause) {
        throw new TRPCError({
          code: "SERVICE_UNAVAILABLE",
          message: "Could not delete all photos. Please try again later.",
          cause,
        });
      }
    },
    { timeout: PHOTO_TRANSACTION_TIMEOUT_MS },
  );
}
