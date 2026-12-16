"use client";

import { useRouter } from "next/navigation";
import { useCallback, useId, useRef, useState } from "react";

import { secondaryActionClass } from "~/app/_lib/action-styles";
import { deleteListingHref, MY_LISTINGS_PATH } from "~/app/_lib/my-listings";
import {
  DeleteListingForm,
  DeleteListingWarning,
} from "~/app/my-listings/delete-listing-form";

/**
 * "Delete" with a confirmation first (US-19: "I can delete a listing after confirming it").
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
  // Changes on every open: the form below remounts, so an error from the last try is gone.
  const [openCount, setOpenCount] = useState(0);
  const router = useRouter();
  const onDeleted = useCallback(() => {
    dialogRef.current?.close();
    router.replace(`${MY_LISTINGS_PATH}?done=deleted`);
    // What `refreshListingPages` does for the redirect: no cached page shows the listing any more.
    router.refresh();
  }, [router]);

  function open(event: React.MouseEvent<HTMLAnchorElement>) {
    // Let Ctrl/Cmd-click open the page in a new tab, as with any link.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    setOpenCount((count) => count + 1);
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
            key={openCount}
            propertyId={propertyId}
            onDeleted={onDeleted}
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
