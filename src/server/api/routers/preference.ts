import { type UserPreference } from "@prisma/client";

import {
  preferenceProvincesSchema,
  setPreferenceSchema,
  type SetPreferenceInput,
} from "~/lib/validators/preference";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { listPropertyProvinces } from "~/server/services/property-list";

/** Get and set return filters ready for property.list, without user or storage metadata. */
function toFilters(row: UserPreference | null): SetPreferenceInput {
  return {
    listingType: row?.listingType ?? undefined,
    propertyTypes: row?.propertyTypes ?? [],
    minPriceCents: row?.minPriceCents ?? undefined,
    maxPriceCents: row?.maxPriceCents ?? undefined,
    minBedrooms: row?.minBedrooms ?? undefined,
    minAreaM2: row?.minAreaM2 ?? undefined,
    city: row?.city ?? undefined,
    province: row?.province ?? undefined,
  };
}

export const preferenceRouter = createTRPCRouter({
  provinces: protectedProcedure
    .input(preferenceProvincesSchema)
    .query(({ ctx, input }) => listPropertyProvinces(ctx.db, input)),

  get: protectedProcedure.query(async ({ ctx }) => {
    const row = await ctx.db.userPreference.findUnique({
      where: { userId: ctx.session.user.id },
    });
    return toFilters(row);
  }),

  set: protectedProcedure
    .input(setPreferenceSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      // Prisma skips undefined fields on update. Clear every omitted filter instead.
      const fields = {
        listingType: input.listingType ?? null,
        propertyTypes: input.propertyTypes ?? [],
        minPriceCents: input.minPriceCents ?? null,
        maxPriceCents: input.maxPriceCents ?? null,
        minBedrooms: input.minBedrooms ?? null,
        minAreaM2: input.minAreaM2 ?? null,
        city: input.city ?? null,
        province: input.province ?? null,
      };
      const row = await ctx.db.userPreference.upsert({
        where: { userId },
        create: { userId, ...fields },
        update: fields,
      });
      return toFilters(row);
    }),
});
