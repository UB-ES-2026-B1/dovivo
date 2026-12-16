"use client";

import { useActionState, useEffect } from "react";

import { deleteListing } from "~/app/my-listings/actions";
import { initialDeleteListingState } from "~/app/my-listings/form-state";

/**
 * The confirmed delete (US-19.F2): posts the listing id to `deleteListing`, which goes back to
 * "My listings" when it is done. Used inside the dialog and on the confirmation page, so it also
 * works without JavaScript. `cancel` is the way out next to the button (closes the dialog, or a
 * link back).
 */
export function DeleteListingForm({
  propertyId,
  cancel,
  onDeleted,
}: {
  propertyId: string;
  cancel: React.ReactNode;
  /** When set, the action doesn't redirect: this runs after the delete instead (the dialog). */
  onDeleted?: () => void;
}) {
  const [state, formAction, isPending] = useActionState(
    deleteListing,
    initialDeleteListingState,
  );

  useEffect(() => {
    if (state.deleted) onDeleted?.();
  }, [state.deleted, onDeleted]);

  return (
    <form action={formAction}>
      <input type="hidden" name="propertyId" value={propertyId} />
      {onDeleted && <input type="hidden" name="navigate" value="client" />}
      {state.error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {cancel}
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-red-700 px-5 py-2 font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
        >
          {isPending ? "Deleting…" : "Delete listing"}
        </button>
      </div>
    </form>
  );
}

/** What deleting does, said the same way in the dialog and on the confirmation page. */
export function DeleteListingWarning({ title }: { title: string }) {
  return (
    <p className="text-slate-600">
      <span className="font-medium break-words text-slate-900">
        &quot;{title}&quot;
      </span>{" "}
      will disappear from the search and from your listings. People who saved it
      will see it as no longer available. This can&apos;t be undone.
    </p>
  );
}
