"use client";

import Link from "next/link";
import { useActionState } from "react";

import { SAVED_SEARCHES_PATH } from "~/app/_lib/saved-searches";
import { deleteSavedSearch } from "~/app/saved-searches/actions";
import { initialDeleteSavedSearchState } from "~/app/saved-searches/form-state";

/** The confirmed delete (US-16.F2). On success the action goes back to the list. */
export function DeleteSavedSearchForm({ id }: { id: string }) {
  const [state, formAction, isPending] = useActionState(
    deleteSavedSearch,
    initialDeleteSavedSearchState,
  );

  return (
    <form action={formAction} className="mt-8">
      <input type="hidden" name="id" value={id} />
      {state.error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link
          href={SAVED_SEARCHES_PATH}
          className="rounded-full border border-slate-300 px-5 py-2 text-center font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-red-700 px-5 py-2 font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
        >
          {isPending ? "Deleting…" : "Delete search"}
        </button>
      </div>
    </form>
  );
}
