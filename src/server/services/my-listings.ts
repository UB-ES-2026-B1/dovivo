import { type Prisma } from "@prisma/client";

import {
  type PropertyCard,
  propertyCardSelect,
  toPropertyCard,
} from "~/server/services/property-card";

/**
 * "My listings" (US-19): the owner's listings as cards, plus what the owner needs to manage them
 * (status and dates). Soft-deleted listings are left out by the router.
 */
export const myListingSelect = {
  ...propertyCardSelect,
  status: true,
  createdAt: true,
  updatedAt: true,
  publishedAt: true,
} satisfies Prisma.PropertySelect;

export type MyListingRow = Prisma.PropertyGetPayload<{
  select: typeof myListingSelect;
}>;

export type MyListing = PropertyCard &
  Pick<MyListingRow, "status" | "createdAt" | "updatedAt" | "publishedAt">;

export function toMyListing(row: MyListingRow): MyListing {
  return toPropertyCard(row);
}
