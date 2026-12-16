"use server";

import { TRPCError } from "@trpc/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

import {
  editListingHref,
  MY_LISTINGS_PATH,
  readListingId,
} from "~/app/_lib/my-listings";
import { readPropertyForm, toFormErrors } from "~/app/_lib/property-form";
import {
  type DeleteListingState,
  type EditListingFormState,
} from "~/app/my-listings/form-state";
import { api } from "~/trpc/server";

const NOT_YOURS = "This listing doesn't exist any more or isn't yours.";
const GENERIC_ERROR = "Something went wrong. Please try again.";

/**
 * A listing shows up on many pages (My listings, its own page, the search, favourites), so after
 * changing or deleting one drop every cached page: going back to any of them shows it as it is now.
 */
function refreshListingPages() {
  revalidatePath("/", "layout");
}

function loginUrl(callbackUrl: string) {
  return `/login?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

/**
 * Edit form (US-19.F2): validates it with the same schema as publishing (US-17), replaces the
 * listing (`property.update` writes every field, so an emptied field is cleared) and goes back to
 * "My listings". On error it answers with the values as typed and one message per field. A form
 * action, so it also works without JavaScript.
 */
export async function updateListing(
  previous: EditListingFormState,
  form: FormData,
): Promise<EditListingFormState> {
  const id = readListingId(form);
  if (!id) return { values: previous.values, formError: NOT_YOURS };

  const { values, input, fieldErrors } = readPropertyForm(form);
  if (!input) return { values, fieldErrors };

  try {
    await api.property.update({ id, ...input });
  } catch (error) {
    if (error instanceof TRPCError) {
      if (error.code === "UNAUTHORIZED")
        redirect(loginUrl(editListingHref(id)));
      // The form already uses the server's schema, so this only happens if they drift apart.
      if (error.code === "BAD_REQUEST" && error.cause instanceof ZodError) {
        return {
          values,
          fieldErrors: toFormErrors(error.cause.flatten().fieldErrors),
        };
      }
      // Deleted in another tab, or someone else's (a forged id).
      if (error.code === "NOT_FOUND" || error.code === "FORBIDDEN") {
        return { values, formError: NOT_YOURS };
      }
    }
    console.error("property.update failed", error);
    return { values, formError: GENERIC_ERROR };
  }

  refreshListingPages();
  // Outside the try/catch: `redirect` works by throwing.
  redirect(`${MY_LISTINGS_PATH}?done=updated`);
}

/**
 * Delete, once the user has confirmed it (US-19.F2): soft delete (`property.delete`), so the
 * listing leaves the search but stays in other users' favourites as unavailable. Then back to
 * "My listings". Deleting a listing that is already gone counts as done (a double click, another
 * tab). A form action, so the confirmation page also works without JavaScript.
 */
export async function deleteListing(
  _previous: DeleteListingState,
  form: FormData,
): Promise<DeleteListingState> {
  const id = readListingId(form);
  if (!id) return { error: NOT_YOURS };

  try {
    await api.property.delete({ id });
  } catch (error) {
    const code = error instanceof TRPCError ? error.code : undefined;
    if (code === "UNAUTHORIZED") redirect(loginUrl(MY_LISTINGS_PATH));
    if (code === "FORBIDDEN" || code === "BAD_REQUEST") {
      return { error: NOT_YOURS };
    }
    // NOT_FOUND means it is already deleted: what the user wanted, so carry on.
    if (code !== "NOT_FOUND") {
      console.error("property.delete failed", error);
      return { error: "The listing couldn't be deleted. Please try again." };
    }
  }

  // The dialog on "My listings" (`navigate=client`) refreshes and navigates on the client. Both a
  // redirect and a revalidation re-render that page from this response, and when that unmounts the
  // form still waiting for it the transition can hang: the dialog stays on "Deleting…".
  if (form.get("navigate") === "client") return { deleted: true };
  refreshListingPages();
  redirect(`${MY_LISTINGS_PATH}?done=deleted`);
}
