"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";

import { PropertyFormFields } from "~/app/_components/property-form-fields";
import { MY_LISTINGS_PATH, saveChangesLabel } from "~/app/_lib/my-listings";
import { type PropertyFormValues } from "~/app/_lib/property-form";
import { updateListing } from "~/app/my-listings/actions";

/**
 * Edit a listing (US-19.F2): the publish form (US-17) prefilled with the listing. The server
 * action validates it with the same schema, saves every field and goes back to "My listings"; on
 * error it answers with the values as typed and one message per field. Works without JavaScript
 * too (a plain POST to the same action). `photosBusy` holds "Save changes" while the photos below
 * are uploading, as saving leaves the page and would cut the upload.
 */
export function EditListingForm({
  propertyId,
  initialValues,
  photosBusy = false,
}: {
  propertyId: string;
  initialValues: PropertyFormValues;
  photosBusy?: boolean;
}) {
  const [state, formAction, isPending] = useActionState(updateListing, {
    values: initialValues,
  });
  const formRef = useRef<HTMLFormElement>(null);

  // After a failed submit, move the focus to the first wrong field (as the publish form).
  useEffect(() => {
    if (!state.fieldErrors) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} noValidate className="mt-8">
      <input type="hidden" name="propertyId" value={propertyId} />
      {/* Disabled while saving, so a second click doesn't send it twice. */}
      <fieldset disabled={isPending} className="min-w-0">
        {/*
          `key` remounts the fields with the values the action returned: React resets a form after
          its action runs, and this way the reset shows what the user typed.
        */}
        <PropertyFormFields
          key={JSON.stringify(state.values)}
          values={state.values}
          errors={state.fieldErrors}
        />
      </fieldset>

      {state.formError && (
        <p
          role="alert"
          className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.formError}
        </p>
      )}
      {state.fieldErrors && (
        <p role="alert" className="mt-6 text-sm text-red-600">
          Some fields need fixing. Check the messages above.
        </p>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button
          type="submit"
          disabled={isPending || photosBusy}
          className="rounded-full bg-emerald-700 px-6 py-3 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {saveChangesLabel({ saving: isPending, photosBusy })}
        </button>
        <Link
          href={MY_LISTINGS_PATH}
          className="rounded-full border border-slate-300 px-6 py-3 text-center font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
