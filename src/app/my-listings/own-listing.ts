import "server-only";

import { TRPCError } from "@trpc/server";
import { notFound } from "next/navigation";

import { api } from "~/trpc/server";

/**
 * Loads a listing for its edit or delete page (US-19.F2). Only the owner gets it: a missing,
 * deleted or someone else's listing shows the 404 (as the API, which would answer FORBIDDEN to
 * the action anyway). The caller has already checked there is a session.
 */
export async function getOwnListing(id: string, userId: string) {
  let property;
  try {
    property = await api.property.byId({ id });
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")
    ) {
      notFound();
    }
    throw error;
  }
  // `byId` shows published listings to everyone.
  if (property.owner.id !== userId) notFound();
  return property;
}
