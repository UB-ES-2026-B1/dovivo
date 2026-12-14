"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { secondaryActionClass } from "~/app/_lib/action-styles";
import {
  myListingsNotice,
  type SettableStatus,
  statusActions,
} from "~/app/_lib/my-listings";
import { changeListingStatus } from "~/app/my-listings/status-actions";
import { initialListingStatusState } from "~/app/my-listings/status-state";

/**
 * The status buttons of a listing on "My listings" (US-20.F1: "I can mark a listing as reserved,
 * sold or rented"). One form per listing with a submit button per status (`name="status"`), so it
 * also works without JavaScript. No confirmation: every change can be undone with "Cancel
 * reservation" or "Publish again".
 *
 * The action refreshes the page in its own response, so the new status and buttons arrive with
 * it, and the form stays mounted (same listing): it shows what changed right under the buttons.
 */
export function ListingStatusForm({
  propertyId,
  title,
  status,
  listingType,
}: {
  propertyId: string;
  title: string;
  status: "DRAFT" | "PUBLISHED" | "RESERVED" | "CLOSED";
  listingType: "SALE" | "RENT";
}) {
  const [state, formAction, isPending] = useActionState(
    changeListingStatus,
    initialListingStatusState,
  );
  // Which button was clicked, to say "Saving…" on that one only.
  const [clicked, setClicked] = useState<SettableStatus | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const actions = statusActions(status, listingType);
  const notice = myListingsNotice(state.done);

  // The clicked button disappears with the change: move the focus to the new first button of this
  // listing instead of losing it at the top of the page.
  useEffect(() => {
    if (state.done) formRef.current?.querySelector("button")?.focus();
  }, [state]);

  if (actions.length === 0) return null;

  return (
    <form ref={formRef} action={formAction} className="mt-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="listingType" value={listingType} />
      {/* Disabled while saving, so a second click doesn't send another change. */}
      <fieldset disabled={isPending} className="flex min-w-0 flex-wrap gap-2">
        <legend className="sr-only">Status of &quot;{title}&quot;</legend>
        {actions.map((action) => (
          <button
            key={action.status}
            type="submit"
            name="status"
            value={action.status}
            onClick={() => setClicked(action.status)}
            className={`${secondaryActionClass} disabled:opacity-60`}
          >
            {isPending && clicked === action.status ? "Saving…" : action.label}
          </button>
        ))}
      </fieldset>
      {state.error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {notice && !isPending && (
        <p role="status" className="mt-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
    </form>
  );
}
