import { type Prisma } from "@prisma/client";
import { TRPCError } from "@trpc/server";

import { type PreferenceProvincesParams } from "~/lib/validators/preference";
import {
  type ParsedPropertyFilters,
  propertyFiltersSchema,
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
  property: Pick<
    AppPrismaClient["property"],
    "findMany" | "findUnique" | "count"
  >;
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

const publicListingWhere = {
  status: "PUBLISHED",
  deletedAt: null,
} satisfies Prisma.PropertyWhereInput;

/** Group in PostgreSQL before paginating; Prisma's findMany distinct can deduplicate in memory. */
export async function listPropertyProvinces(
  db: { property: Pick<AppPrismaClient["property"], "groupBy"> },
  { limit, cursor }: PreferenceProvincesParams,
) {
  const items: string[] = [];
  let after = cursor;
  for (;;) {
    const rows = await db.property.groupBy({
      by: ["province"],
      where: {
        ...publicListingWhere,
        province: after === undefined ? undefined : { gt: after },
      },
      orderBy: { province: "asc" },
      take: limit + 1,
    });

    // Publishing accepts free text. Skip unusable names and keep scanning until we have
    // one more valid option or reach the end, even if a whole batch was invalid.
    for (const { province } of rows) {
      after = province;
      const parsed = propertyFiltersSchema.shape.province.safeParse(province);
      if (!parsed.success || parsed.data !== province) continue;
      if (items.length === limit) return { items, nextCursor: items.at(-1) };
      items.push(province);
    }
    if (rows.length <= limit) return { items, nextCursor: undefined };
  }
}

export function propertyListWhere({
  minPriceCents,
  maxPriceCents,
  minAreaM2,
  maxAreaM2,
  hasParking,
  city,
  province,
  neighborhood,
  propertyTypes,
  ...filters
}: Omit<
  ParsedPropertyFilters,
  "limit" | "cursor" | "sort"
>): Prisma.PropertyWhereInput {
  return {
    ...publicListingWhere,
    listingType: filters.listingType,
    // A single explicit type wins over the preferred set. An empty set means any type.
    propertyType:
      filters.propertyType ??
      (propertyTypes?.length ? { in: propertyTypes } : undefined),
    // The dropdown supplies the exact stored name, including case and accents.
    province,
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

type Cursor = NonNullable<ParsedPropertyFilters["cursor"]>;

/** Inclusive boundary: the extra row was not sent on the previous page. */
async function cursorBoundary(
  db: PropertyListDb,
  cursor: Cursor,
): Promise<Prisma.PropertyWhereInput> {
  const id = { lte: cursor.id };
  switch (cursor.sort) {
    case "NEWEST": {
      let date = cursor.key;
      if (date === undefined) {
        // Pre-deploy cuids have no key. Only this compatibility path needs the original row.
        const row = await db.property.findUnique({
          where: { id: cursor.id },
          select: { publishedAt: true },
        });
        if (!row) return { id: { in: [] } };
        date = row.publishedAt;
      }
      // PostgreSQL's default for DESC is NULLS FIRST.
      if (date === null)
        return {
          OR: [{ publishedAt: null, id }, { publishedAt: { not: null } }],
        };
      return { OR: [{ publishedAt: { lt: date } }, { publishedAt: date, id }] };
    }
    case "PRICE_ASC":
      return {
        OR: [
          { priceCents: { gt: cursor.key } },
          { priceCents: cursor.key, id: { gte: cursor.id } },
        ],
      };
    case "PRICE_DESC":
      return {
        OR: [
          { priceCents: { lt: cursor.key } },
          { priceCents: cursor.key, id },
        ],
      };
    case "AREA_DESC":
      if (cursor.key === null) return { areaM2: null, id };
      return {
        OR: [
          { areaM2: { lt: cursor.key } },
          { areaM2: cursor.key, id },
          { areaM2: null },
        ],
      };
  }
}

export async function listPropertyCards(
  db: PropertyListDb,
  { limit, cursor, sort, ...filters }: ParsedPropertyFilters,
): Promise<PropertyListPage> {
  if (cursor && cursor.sort !== sort) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The cursor belongs to a different sort.",
    });
  }
  const where = propertyListWhere(filters);
  const [rows, total] = await Promise.all([
    db.property.findMany({
      where: cursor
        ? { AND: [where, await cursorBoundary(db, cursor)] }
        : where,
      select: { ...propertyCardSelect, publishedAt: true },
      orderBy: propertyListOrderBy[sort],
      // One extra row: if it comes back, it is the first listing of the next page (the cursor is
      // inclusive).
      take: limit + 1,
    }),
    // Same `where`, no cursor: the total of the whole search. "Load more" pages skip it.
    cursor ? undefined : db.property.count({ where }),
  ]);

  const extra = rows.length > limit ? rows.pop() : undefined;
  let nextCursor: string | undefined;
  if (extra) {
    const key =
      sort === "NEWEST"
        ? extra.publishedAt?.toISOString()
        : sort === "AREA_DESC"
          ? extra.areaM2
          : extra.priceCents;
    nextCursor = `${sort}:${extra.id}:${key ?? "null"}`;
  }
  return {
    items: rows.map(({ publishedAt: _publishedAt, ...card }) =>
      toPropertyCard(card),
    ),
    nextCursor,
    total,
  };
}
