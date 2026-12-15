"use server";

import { TRPCError } from "@trpc/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

import {
  editSavedSearchHref,
  hasFilters,
  loginUrl,
  readSavedSearchForm,
  readSearchName,
  readSearchToSave,
  SAVED_SEARCHES_PATH,
  saveSearchHref,
  searchRangeError,
  toSavedSearchFormErrors,
} from "~/app/_lib/saved-searches";
import {
  type AlertsState,
  type DeleteSavedSearchState,
  type EditSavedSearchState,
  type SaveSearchState,
} from "~/app/saved-searches/form-state";
import { savedSearchIdSchema } from "~/lib/validators/saved-search";
import { api } from "~/trpc/server";

const GONE = "This search doesn't exist any more.";
const GENERIC_ERROR = "Something went wrong. Please try again.";

const codeOf = (error: unknown) =>
  error instanceof TRPCError ? error.code : undefined;

function readId(form: FormData): string | undefined {
  return savedSearchIdSchema.safeParse({ id: form.get("id") }).data?.id;
}

/**
 * Saves the current search (US-16.F1). The filters travel as the query string of the form's own
 * URL and are read again here, so only valid ones are saved. On success the form is replaced by a
 * confirmation, so it can't be sent twice. Works without JavaScript too, as every action here.
 */
export async function saveSearch(
  _previous: SaveSearchState,
  form: FormData,
): Promise<SaveSearchState> {
  const { name, error: nameErrors } = readSearchName(form);
  const alertsEnabled = form.get("alertsEnabled") === "on";
  if (nameErrors) return { name, alertsEnabled, nameErrors };

  const search = form.get("search");
  const filters = readSearchToSave(
    Object.fromEntries(
      new URLSearchParams(typeof search === "string" ? search : ""),
    ),
  );
  if (!hasFilters(filters)) {
    return { name, alertsEnabled, formError: "This search has no filters." };
  }
  const formError = searchRangeError(filters);
  if (formError) return { name, alertsEnabled, formError };

  try {
    await api.savedSearch.create({ name, filters, alertsEnabled });
  } catch (error) {
    const code = codeOf(error);
    if (code === "UNAUTHORIZED") redirect(loginUrl(saveSearchHref(filters)));
    // A BAD_REQUEST that isn't about the input: the account has too many searches. The message
    // is the API's, which knows the limit.
    if (
      error instanceof TRPCError &&
      code === "BAD_REQUEST" &&
      !(error.cause instanceof ZodError)
    ) {
      return {
        name,
        alertsEnabled,
        formError: error.message,
        limitReached: true,
      };
    }
    console.error("savedSearch.create failed", error);
    return { name, alertsEnabled, formError: GENERIC_ERROR };
  }

  revalidatePath(SAVED_SEARCHES_PATH);
  return { name, alertsEnabled, saved: true };
}

/** Saves the edit form (US-16.F2): name, filters (all replaced) and alerts. Then back to the list. */
export async function updateSavedSearch(
  previous: EditSavedSearchState,
  form: FormData,
): Promise<EditSavedSearchState> {
  const id = readId(form);
  if (!id) return { values: previous.values, formError: GONE };

  const { values, input, fieldErrors } = readSavedSearchForm(form);
  if (!input) return { values, fieldErrors };

  try {
    await api.savedSearch.update({ id, ...input });
  } catch (error) {
    const code = codeOf(error);
    if (code === "UNAUTHORIZED") redirect(loginUrl(editSavedSearchHref(id)));
    if (code === "NOT_FOUND") return { values, formError: GONE };
    // The form already uses the server's schema, so this only happens if they drift apart.
    if (error instanceof TRPCError && error.cause instanceof ZodError) {
      return {
        values,
        fieldErrors: toSavedSearchFormErrors(error.cause.flatten().fieldErrors),
      };
    }
    console.error("savedSearch.update failed", error);
    return { values, formError: GENERIC_ERROR };
  }

  revalidatePath(SAVED_SEARCHES_PATH);
  // Outside the try/catch: `redirect` works by throwing.
  redirect(`${SAVED_SEARCHES_PATH}?done=updated`);
}

/** Pauses or resumes the alerts of one search from the list (US-16.F2). */
export async function setAlerts(
  _previous: AlertsState,
  form: FormData,
): Promise<AlertsState> {
  const id = readId(form);
  if (!id) return { error: GONE };
  const alertsEnabled = form.get("alerts") === "on";

  try {
    await api.savedSearch.update({ id, alertsEnabled });
  } catch (error) {
    const code = codeOf(error);
    if (code === "UNAUTHORIZED") redirect(loginUrl(SAVED_SEARCHES_PATH));
    if (code === "NOT_FOUND") return { error: GONE };
    console.error("savedSearch.update failed", error);
    return { error: GENERIC_ERROR };
  }

  revalidatePath(SAVED_SEARCHES_PATH);
  return {
    message: alertsEnabled
      ? "Alerts are on. We'll email you about homes published from now on."
      : "Alerts paused.",
  };
}

/**
 * Deletes a search once confirmed (US-16.F2), then back to the list. One that is already gone
 * counts as done (a double click, another tab).
 */
export async function deleteSavedSearch(
  _previous: DeleteSavedSearchState,
  form: FormData,
): Promise<DeleteSavedSearchState> {
  const id = readId(form);
  if (!id) return { error: GONE };

  try {
    await api.savedSearch.delete({ id });
  } catch (error) {
    const code = codeOf(error);
    if (code === "UNAUTHORIZED") redirect(loginUrl(SAVED_SEARCHES_PATH));
    if (code !== "NOT_FOUND") {
      console.error("savedSearch.delete failed", error);
      return { error: "The search couldn't be deleted. Please try again." };
    }
  }

  revalidatePath(SAVED_SEARCHES_PATH);
  redirect(`${SAVED_SEARCHES_PATH}?done=deleted`);
}
