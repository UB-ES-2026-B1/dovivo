"use server";

import { TRPCError } from "@trpc/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  MY_LISTINGS_PATH,
  readListingId,
  readListingStatus,
  readListingType,
  statusChangeDone,
} from "~/app/_lib/my-listings";
import { type ListingStatusState } from "~/app/my-listings/status-state";
import { api } from "~/trpc/server";

const NOT_YOURS = "This listing doesn't exist any more or isn't yours.";
const CHANGED_MEANWHILE =
  "This listing's status changed in the meantime, maybe in another tab. Check its status and try again.";
const GENERIC_ERROR = "The status couldn't be changed. Please try again.";

/**
 * The status buttons on "My listings" (US-20.F1): reserve, sold or rented, cancel the reservation,
 * publish again. Calls `property.setStatus` and drops every cached page (the listing leaves or
 * comes back to the search; its page and favourites show the new status). A form action, so it
 * also works without JavaScript.
 *
 * It answers `{ done }` instead of redirecting: the revalidation already sends "My listings" with
 * the new status in this same response, and the form (still mounted) shows the notice. A redirect
 * or a client navigation on top of it can leave the button stuck on "Saving…" (as the delete
 * dialog, fixed in #166).
 */
export async function changeListingStatus(
  _previous: ListingStatusState,
  form: FormData,
): Promise<ListingStatusState> {
  const id = readListingId(form);
  if (!id) return { error: NOT_YOURS };
  const status = readListingStatus(form);
  // Only a forged form gets here: the buttons only post the allowed statuses.
  if (!status) return { error: GENERIC_ERROR };

  try {
    await api.property.setStatus({ id, status });
  } catch (error) {
    const code = error instanceof TRPCError ? error.code : undefined;
    if (code === "UNAUTHORIZED") {
      redirect(`/login?callbackUrl=${encodeURIComponent(MY_LISTINGS_PATH)}`);
    }
    if (code === "NOT_FOUND" || code === "FORBIDDEN") {
      return { error: NOT_YOURS };
    }
    if (code === "CONFLICT") {
      // The page showed an old status (changed in another tab): refresh it so the right buttons
      // appear with the error.
      refreshListingPages();
      return { error: CHANGED_MEANWHILE };
    }
    console.error("property.setStatus failed", error);
    return { error: GENERIC_ERROR };
  }

  refreshListingPages();
  return { done: statusChangeDone(status, readListingType(form)) };
}

/** As in `actions.ts`: the listing shows up on many pages, so drop every cached one. */
function refreshListingPages() {
  revalidatePath("/", "layout");
}
