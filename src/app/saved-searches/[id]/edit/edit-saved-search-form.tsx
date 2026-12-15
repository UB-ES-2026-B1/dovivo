"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";

import { Field } from "~/app/_components/form-field";
import { PreferenceFields } from "~/app/_components/preference-fields";
import {
  NAME_MAX_LENGTH,
  SAVED_SEARCHES_PATH,
  type SavedSearchFormValues,
} from "~/app/_lib/saved-searches";
import { updateSavedSearch } from "~/app/saved-searches/actions";

/**
 * Edit form of a saved search (US-16.F2): the preference fields (US-15) plus the filters only a
 * search has. On success the action goes back to the list.
 */
export function EditSavedSearchForm({
  id,
  initialValues,
  provinces,
}: {
  id: string;
  initialValues: SavedSearchFormValues;
  provinces: string[];
}) {
  const [state, formAction, isPending] = useActionState(updateSavedSearch, {
    values: initialValues,
  });
  const formRef = useRef<HTMLFormElement>(null);
  const { values, fieldErrors: errors = {} } = state;

  useEffect(() => {
    if (!state.fieldErrors) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} noValidate className="mt-8">
      <input type="hidden" name="id" value={id} />
      <fieldset disabled={isPending} className="min-w-0">
        {/* `key` remounts the fields with the returned values: React resets a form after its action. */}
        <div key={JSON.stringify(values)} className="space-y-6">
          <Field
            label="Name"
            name="name"
            maxLength={NAME_MAX_LENGTH}
            defaultValue={values.name}
            errors={errors.name}
          />
          <PreferenceFields
            values={values}
            errors={errors}
            provinces={provinces}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Neighbourhood"
              name="neighborhood"
              maxLength={100}
              hint="Full name, e.g. Gràcia"
              defaultValue={values.neighborhood}
              errors={errors.neighborhood}
            />
            <Field
              label="Max area (m²)"
              name="maxAreaM2"
              inputMode="numeric"
              maxLength={10}
              defaultValue={values.maxAreaM2}
              errors={errors.maxAreaM2}
            />
            <Field
              label="Bathrooms (min)"
              name="minBathrooms"
              inputMode="numeric"
              maxLength={10}
              defaultValue={values.minBathrooms}
              errors={errors.minBathrooms}
            />
          </div>
          <Checkbox
            label="With parking"
            name="hasParking"
            defaultChecked={values.hasParking}
          />
          <Checkbox
            label="Email me when new homes match this search"
            name="alertsEnabled"
            defaultChecked={values.alertsEnabled}
          />
        </div>
      </fieldset>

      {(state.formError ?? state.fieldErrors) && (
        <p
          role="alert"
          className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.formError ??
            errors.filters?.[0] ??
            "Some fields need fixing. Check the messages above."}
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-emerald-700 px-6 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {isPending ? "Saving…" : "Save changes"}
        </button>
        <Link
          href={SAVED_SEARCHES_PATH}
          className="rounded-full border border-slate-300 bg-white px-6 py-2 font-medium text-slate-700 hover:bg-slate-100"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Checkbox({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-4 accent-emerald-700"
      />
      {label}
    </label>
  );
}
