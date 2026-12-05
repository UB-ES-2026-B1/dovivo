import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import {
  type PropertyFilters,
  type PropertySort,
} from "~/lib/validators/property";
import { type AppPrismaClient } from "~/server/db-omit";
import {
  type PropertyCard,
  propertyCardSelect,
  toPropertyCard,
} from "~/server/services/property-card";
import { normalizeSearchText } from "~/lib/search-text";

/**
 * Public listing search (US-09, filters from US-10). Pure function: the database is passed in, so the router, unit
 * tests (with a fake) and the benchmark (`prisma/bench-list.ts`, real database) run the same query.
 */

/** The slice of Prisma this function uses; tests pass a fake implementing only this. */
export type PropertyListDb = {
  property: Pick<AppPrismaClient["property"], "findMany" | "count">;
};

export type PropertyListPage = {
  items: PropertyCard[];
  /** Pass it back as `cursor` to get the next page; `undefined` on the last page. */
  nextCursor: string | undefined;
  /**
   * Listings matching the filters across all pages, for the results counter (US-10). Only counted
   * on the first page (no `cursor`): later pages return `undefined`, keep the first page's value.
   */
  total: number | undefined;
};

/** Only listings visitors can see: published and not soft-deleted. */
export function propertyListWhere({
  minPriceCents,
  maxPriceCents,
  minAreaM2,
  maxAreaM2,
  hasParking,
  city,
  neighborhood,
  ...filters
}: Omit<
  PropertyFilters,
  "limit" | "cursor" | "sort"
>): Prisma.PropertyWhereInput {
  return {
    status: "PUBLISHED",
    deletedAt: null,
    listingType: filters.listingType,
    propertyType: filters.propertyType,
    // Compared on the normalised search keys (US-10): ignores case and accents, uses the index.
    citySearch: city ? normalizeSearchText(city) : undefined,
    neighborhoodSearch: neighborhood
      ? normalizeSearchText(neighborhood)
      : undefined,
    bedrooms: filters.minBedrooms ? { gte: filters.minBedrooms } : undefined,
    bathrooms: filters.minBathrooms ? { gte: filters.minBathrooms } : undefined,
    priceCents: { gte: minPriceCents, lte: maxPriceCents },
    // `areaM2` is optional: only filter when asked, so listings without it are not dropped. A minimum
    // of 0 means "no minimum", as for bedrooms and bathrooms (`areaM2 >= 0` would drop NULLs).
    areaM2:
      minAreaM2 || maxAreaM2 !== undefined
        ? { gte: minAreaM2 === 0 ? undefined : minAreaM2, lte: maxAreaM2 }
        : undefined,
    hasParking: hasParking ? true : undefined,
  };
}

/** `id` makes each order unique, even among listings without an area. */
export const propertyListOrderBy = {
  NEWEST: [{ publishedAt: "desc" }, { id: "desc" }],
  PRICE_ASC: [{ priceCents: "asc" }, { id: "asc" }],
  PRICE_DESC: [{ priceCents: "desc" }, { id: "desc" }],
  AREA_DESC: [{ areaM2: { sort: "desc", nulls: "last" } }, { id: "desc" }],
} satisfies Record<PropertySort, Prisma.PropertyOrderByWithRelationInput[]>;

const invalidCursor = () =>
  new TRPCError({
    code: "BAD_REQUEST",
    message: "Invalid listing cursor. Restart from the first page.",
  });

export async function listPropertyCards(
  db: PropertyListDb,
  { limit, cursor, sort, ...filters }: PropertyFilters,
): Promise<PropertyListPage> {
  const prefix = `${sort}:`;
  if (cursor !== undefined && !cursor.startsWith(prefix)) throw invalidCursor();
  const cursorId = cursor?.slice(prefix.length);
  const where = propertyListWhere(filters);
  const [rows, total] = await Promise.all([
    db.property.findMany({
      where,
      select: propertyCardSelect,
      orderBy: propertyListOrderBy[sort],
      // One extra row: if it comes back, it is the first listing of the next page (the cursor is
      // inclusive).
      take: limit + 1,
      cursor: cursorId ? { id: cursorId } : undefined,
    }),
    // Same `where`, no cursor: the total of the whole search. "Load more" pages skip it.
    cursor ? undefined : db.property.count({ where }),
  ]);

  // An inclusive cursor must still be the first visible match on its page.
  if (cursorId !== undefined && rows[0]?.id !== cursorId) throw invalidCursor();
  const extra = rows.length > limit ? rows.pop() : undefined;
  const nextCursor = extra ? `${prefix}${extra.id}` : undefined;
  return { items: rows.map(toPropertyCard), nextCursor, total };
}
