// Not in `status-actions.ts`: a "use server" file can only export async functions.

/**
 * The status buttons of one listing on "My listings" (US-20.F1): an error, or what changed (the
 * same values as `?done=`, for `myListingsNotice`).
 */
export type ListingStatusState = {
  error?: string;
  done?: "reserved" | "sold" | "rented" | "reopened";
};

export const initialListingStatusState: ListingStatusState = {};
