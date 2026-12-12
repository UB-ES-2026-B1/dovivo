import { TRPCError } from "@trpc/server";

import {
  createPropertySchema,
  propertyFiltersSchema,
  propertyIdSchema,
  setPropertyStatusSchema,
  type SetPropertyStatusInput,
  updatePropertySchema,
} from "~/lib/validators/property";
import { photoRouter } from "~/server/api/routers/photo";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "~/server/api/trpc";
import {
  canViewPropertyDetail,
  propertyDetailSelect,
  toPropertyDetail,
} from "~/server/services/property-detail";
import { listPropertyCards } from "~/server/services/property-list";
import { myListingSelect, toMyListing } from "~/server/services/my-listings";
import { propertySearchColumns } from "~/lib/search-text";
import { type AppPrismaClient } from "~/server/db-omit";

// Source states for each target. Excluding the target itself keeps retries from bumping updatedAt.
const statusSources: Record<
  SetPropertyStatusInput["status"],
  SetPropertyStatusInput["status"][]
> = {
  PUBLISHED: ["RESERVED", "CLOSED"],
  RESERVED: ["PUBLISHED"],
  CLOSED: ["PUBLISHED", "RESERVED"],
};

/** Diagnose an owner-scoped update that matched no row. Only an already-applied status succeeds. */
async function ownedListingError(
  db: { property: Pick<AppPrismaClient["property"], "findUnique"> },
  id: string,
  userId: string,
  conflictMessage?: string,
  requestedStatus?: SetPropertyStatusInput["status"],
): Promise<void> {
  const property = await db.property.findUnique({
    where: { id },
    select: { ownerId: true, deletedAt: true, status: true },
  });
  if (!property || property.deletedAt) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
  if (property.ownerId !== userId) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  if (requestedStatus && property.status === requestedStatus) return;
  if (conflictMessage) {
    throw new TRPCError({ code: "CONFLICT", message: conflictMessage });
  }
  throw new TRPCError({ code: "NOT_FOUND" });
}

export const propertyRouter = createTRPCRouter({
  /** Listing photos (US-18): `property.photos.createUpload`, `confirm`, `update`, `delete`. */
  photos: photoRouter,

  /**
   * Public search used by the /buy and /rent pages (US-09): published listings as cards (see
   * `propertyCardSelect`), newest first, cursor-based pagination.
   */
  list: publicProcedure
    .input(propertyFiltersSchema)
    .query(({ ctx, input }) => listPropertyCards(ctx.db, input)),

  /**
   * Public listing detail (US-12): every public field, the gallery ordered by `position` and the
   * advertiser's name and avatar (never their contact data). `NOT_FOUND` when the listing is
   * missing, soft-deleted (also for its owner) or someone else's draft.
   */
  byId: publicProcedure
    .input(propertyIdSchema)
    .query(async ({ ctx, input }) => {
      const property = await ctx.db.property.findUnique({
        where: { id: input.id },
        select: propertyDetailSelect,
      });

      if (!property || !canViewPropertyDetail(property, ctx.session?.user.id)) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      return toPropertyDetail(property);
    }),

  /**
   * "My listings" (US-19): every listing of the logged-in user in any status (drafts included) as
   * cards with their status and dates, last edited first. Soft-deleted listings are left out.
   */
  mine: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.property.findMany({
      where: { ownerId: ctx.session.user.id, deletedAt: null },
      select: myListingSelect,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
    return rows.map(toMyListing);
  }),

  /**
   * Publish flow, step 1 (US-17): creates a DRAFT owned by the current user. The client then adds
   * photos (US-18) and calls `publish` to make it visible in the list and the search. The owner
   * always comes from the session: `ownerId` or `status` in the input are stripped by zod and
   * `ownerId` is set after the spread, so the body can't override it.
   */
  create: protectedProcedure
    .input(createPropertySchema)
    .mutation(({ ctx, input }) =>
      ctx.db.property.create({
        data: {
          ...input,
          ...propertySearchColumns(input),
          ownerId: ctx.session.user.id,
        },
      }),
    ),

  /** Publish flow, step 2 (US-17): DRAFT → PUBLISHED. Only the owner. */
  publish: protectedProcedure
    .input(propertyIdSchema)
    .mutation(async ({ ctx, input }) => {
      // Check and update in a single statement so two concurrent calls can't both publish, and a
      // RESERVED/CLOSED listing never goes back to PUBLISHED with a fresh publishedAt.
      const { count } = await ctx.db.property.updateMany({
        where: {
          id: input.id,
          ownerId: ctx.session.user.id,
          deletedAt: null,
          status: "DRAFT",
        },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      });

      if (count === 0) {
        await ownedListingError(
          ctx.db,
          input.id,
          ctx.session.user.id,
          "Only draft listings can be published.",
        );
      }

      return ctx.db.property.findUniqueOrThrow({ where: { id: input.id } });
    }),

  setStatus: protectedProcedure
    .input(setPropertyStatusSchema)
    .mutation(async ({ ctx, input: { id, status } }) => {
      const ownerId = ctx.session.user.id;
      const { count } = await ctx.db.property.updateMany({
        where: {
          id,
          ownerId,
          deletedAt: null,
          status: { in: statusSources[status] },
        },
        data: { status },
      });
      if (count === 0) {
        await ownedListingError(
          ctx.db,
          id,
          ownerId,
          "This status change is not allowed. Publish drafts first, and reopen closed listings before reserving them.",
          status,
        );
      }
      return { id, status };
    }),

  /**
   * Edit a listing (US-19), only its owner. Same validation as `create` and it replaces every field
   * (see `updatePropertySchema`): optional fields left out are cleared. Status, owner and dates are
   * never written here; any status can be edited. Scoped to the owner in the same statement, so a
   * listing deleted meanwhile is never written.
   */
  update: protectedProcedure
    .input(updatePropertySchema)
    .mutation(async ({ ctx, input: { id, ...fields } }) => {
      const { count } = await ctx.db.property.updateMany({
        where: { id, ownerId: ctx.session.user.id, deletedAt: null },
        data: {
          ...fields,
          // `undefined` would keep the old value in Prisma: clear what the form left empty.
          bedrooms: fields.bedrooms ?? null,
          bathrooms: fields.bathrooms ?? null,
          areaM2: fields.areaM2 ?? null,
          floor: fields.floor ?? null,
          neighborhood: fields.neighborhood ?? null,
          postalCode: fields.postalCode ?? null,
          hasElevator: fields.hasElevator ?? false,
          hasParking: fields.hasParking ?? false,
          isFurnished: fields.isFurnished ?? false,
          ...propertySearchColumns(fields),
        },
      });

      if (count === 0) {
        await ownedListingError(ctx.db, id, ctx.session.user.id);
      }

      return ctx.db.property.findUniqueOrThrow({ where: { id } });
    }),

  /**
   * Delete a listing (US-19), only its owner. Soft delete (`deletedAt`): it disappears from the
   * search, the detail page and "my listings", but favourites (US-14) and chats keep pointing to it
   * (favourites show it as unavailable). Deleting it again answers NOT_FOUND.
   */
  delete: protectedProcedure
    .input(propertyIdSchema)
    .mutation(async ({ ctx, input }) => {
      const { count } = await ctx.db.property.updateMany({
        where: { id: input.id, ownerId: ctx.session.user.id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      if (count === 0) {
        await ownedListingError(ctx.db, input.id, ctx.session.user.id);
      }

      return { id: input.id };
    }),
});
