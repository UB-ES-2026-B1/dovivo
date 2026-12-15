import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { savedSearchFiltersSchema } from "~/lib/validators/property";
import {
  createSavedSearchSchema,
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
  return { ...row, filters: savedSearchFiltersSchema.parse(row.filters) };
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
      const row = await ctx.db.savedSearch.create({
        data: { ...input, userId: ctx.session.user.id },
        select,
      });
      return toSavedSearch(row);
    }),

  update: protectedProcedure
    .input(updateSavedSearchSchema)
    .mutation(async ({ ctx, input: { id, ...data } }) => {
      // Check ownership in the write itself. A private search is invisible to other users.
      const [row] = await ctx.db.savedSearch.updateManyAndReturn({
        where: { id, userId: ctx.session.user.id },
        data,
        select,
      });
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
