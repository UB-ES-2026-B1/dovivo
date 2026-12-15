import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { savedSearchFiltersSchema } from "~/lib/validators/property";
import {
  createSavedSearchSchema,
  MAX_SAVED_SEARCHES,
  savedSearchIdSchema,
  savedSearchListSchema,
  updateSavedSearchSchema,
} from "~/lib/validators/saved-search";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";

const select = {
  id: true,
  name: true,
  filters: true,
  alertsEnabled: true,
  lastAlertedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SavedSearchSelect;

function toSavedSearch(
  row: Prisma.SavedSearchGetPayload<{ select: typeof select }>,
) {
  const parsed = savedSearchFiltersSchema.safeParse(row.filters);
  if (!parsed.success) {
    // Keep the row manageable without exposing the stored JSON or widening the search.
    console.warn(`[savedSearch] Invalid stored filters for ${row.id}`);
  }
  return { ...row, filters: parsed.success ? parsed.data : null };
}

export const savedSearchRouter = createTRPCRouter({
  list: protectedProcedure
    .input(savedSearchListSchema)
    .query(async ({ ctx, input: { limit, cursor } }) => {
      const rows = await ctx.db.savedSearch.findMany({
        where: {
          userId: ctx.session.user.id,
          ...(cursor && {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
        select,
      });
      const last = rows.length > limit ? rows[limit - 1] : undefined;
      return {
        items: rows.slice(0, limit).map(toSavedSearch),
        nextCursor: last
          ? { createdAt: last.createdAt, id: last.id }
          : undefined,
      };
    }),

  create: protectedProcedure
    .input(createSavedSearchSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const row = await ctx.db.$transaction(async (tx) => {
        // Serialize the quota check and insertion even for two simultaneous first saves.
        const [owner] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        if (!owner) throw new TRPCError({ code: "UNAUTHORIZED" });
        const count = await tx.savedSearch.count({ where: { userId } });
        if (count >= MAX_SAVED_SEARCHES) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `You can save up to ${MAX_SAVED_SEARCHES} searches. Delete one before saving another.`,
          });
        }
        return tx.savedSearch.create({ data: { ...input, userId }, select });
      });
      return toSavedSearch(row);
    }),

  update: protectedProcedure
    .input(updateSavedSearchSchema)
    .mutation(async ({ ctx, input: { id, ...data } }) => {
      const userId = ctx.session.user.id;
      const where = { id, userId };
      // Only a real off -> on transition skips the paused interval. Hold the same
      // lock as the worker until both halves of the checkpoint have been reset.
      const [row] = data.alertsEnabled
        ? await ctx.db.$transaction(async (tx) => {
            const [current] = await tx.$queryRaw<{ alertsEnabled: boolean }[]>`
              SELECT "alertsEnabled" FROM "SavedSearch"
              WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
            if (!current) throw new TRPCError({ code: "NOT_FOUND" });
            return tx.savedSearch.updateManyAndReturn({
              where,
              data: current.alertsEnabled
                ? data
                : {
                    ...data,
                    lastAlertedAt: new Date(),
                    lastAlertedPropertyId: null,
                  },
              select,
            });
          })
        : await ctx.db.savedSearch.updateManyAndReturn({ where, data, select });
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      return toSavedSearch(row);
    }),

  delete: protectedProcedure
    .input(savedSearchIdSchema)
    .mutation(async ({ ctx, input: { id } }) => {
      const { count } = await ctx.db.savedSearch.deleteMany({
        where: { id, userId: ctx.session.user.id },
      });
      if (!count) throw new TRPCError({ code: "NOT_FOUND" });
      return { id };
    }),
});
