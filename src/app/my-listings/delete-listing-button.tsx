"use client";

import { useId, useRef } from "react";

import { deleteListingHref } from "~/app/_lib/my-listings";
import {
  DeleteListingForm,
  DeleteListingWarning,
} from "~/app/my-listings/delete-listing-form";

export const secondaryActionClass =
  "inline-flex items-center justify-center rounded-full border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:border-emerald-700 hover:text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:outline-none";

/**
 * "Delete" with a confirmation first (US-19: "puc eliminar un anunci després de confirmar-ho").
 * It is a link to the confirmation page, so it works before JavaScript loads; with JavaScript it
 * opens the same confirmation in a modal `<dialog>` instead (focus trapped, Escape closes it).
 */
export function DeleteListingButton({
  propertyId,
  title,
}: {
  propertyId: string;
  title: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  function open(event: React.MouseEvent<HTMLAnchorElement>) {
    // Let Ctrl/Cmd-click open the page in a new tab, as with any link.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    dialogRef.current?.showModal();
  }

  return (
    <>
      <a
        href={deleteListingHref(propertyId)}
        onClick={open}
        aria-label={`Delete "${title}"`}
        className={`${secondaryActionClass} hover:border-red-700 hover:text-red-700`}
      >
        Delete
      </a>
      <dialog
        ref={dialogRef}
        aria-labelledby={headingId}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl p-6 shadow-xl backdrop:bg-slate-900/50"
      >
        <h2 id={headingId} className="text-xl font-semibold">
          Delete this listing?
        </h2>
        <div className="mt-3">
          <DeleteListingWarning title={title} />
        </div>
        <div className="mt-6">
          <DeleteListingForm
            propertyId={propertyId}
            cancel={
              <button
                type="button"
                // The first focusable control: Enter right after opening cancels, not deletes.
                autoFocus
                onClick={() => dialogRef.current?.close()}
                className="rounded-full border border-slate-300 px-5 py-2 font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:outline-none"
              >
                Cancel
              </button>
            }
          />
        </div>
      </dialog>
    </>
  );
}
