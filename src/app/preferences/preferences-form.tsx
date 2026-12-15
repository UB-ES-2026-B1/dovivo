"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";

import { Field } from "~/app/_components/form-field";
import { Select } from "~/app/_components/property-form-fields";
import { listingTypeLabel, propertyTypeLabel } from "~/app/_lib/listing-text";
import {
  type PreferenceFormErrors,
  type PreferenceFormValues,
} from "~/app/_lib/preferences";
import { savePreferences } from "~/app/preferences/actions";
import {
  listingTypeSchema,
  propertyTypeSchema,
} from "~/lib/validators/property";

/**
 * Search preferences form (US-15). The server action saves the whole form and answers with the
 * values as saved, or as typed with one message per field. Works without JavaScript too.
 */
export function PreferencesForm({
  initialValues,
  provinces,
  canClear,
}: {
  initialValues: PreferenceFormValues;
  provinces: string[];
  /** Whether there is something saved to clear. */
  canClear: boolean;
}) {
  const [state, formAction, isPending] = useActionState(savePreferences, {
    values: initialValues,
  });
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // The button is disabled while saving and loses the focus: move it to the first wrong field, or
  // to the confirmation.
  useEffect(() => {
    if (state.fieldErrors) {
      formRef.current
        ?.querySelector<HTMLElement>("[aria-invalid='true']")
        ?.focus();
    } else if (state.message) {
      messageRef.current?.focus();
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} noValidate className="mt-8">
      {state.message && !isPending && (
        <div
          ref={messageRef}
          role="status"
          tabIndex={-1}
          className="mb-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 focus:outline-none"
        >
          {state.message}{" "}
          <Link href="/" className="font-medium underline underline-offset-4">
            See homes
          </Link>
        </div>
      )}

      <fieldset disabled={isPending} className="min-w-0">
        {/* `key` remounts the fields with the returned values: React resets a form after its action. */}
        <PreferenceFields
          key={JSON.stringify(state.values)}
          values={state.values}
          errors={state.fieldErrors}
          provinces={provinces}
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

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-emerald-700 px-6 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {isPending ? "Saving…" : "Save preferences"}
        </button>
        {canClear && (
          <button
            type="submit"
            name="intent"
            value="clear"
            disabled={isPending}
            className="rounded-full border border-slate-300 bg-white px-6 py-2 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            Clear preferences
          </button>
        )}
      </div>
    </form>
  );
}

function PreferenceFields({
  values,
  errors = {},
  provinces,
}: {
  values: PreferenceFormValues;
  errors?: PreferenceFormErrors;
  provinces: string[];
}) {
  // The saved province stays in the list even if its last listing is gone, so it isn't lost.
  const provinceOptions =
    values.province && !provinces.includes(values.province)
      ? [values.province, ...provinces]
      : provinces;

  return (
    <div className="space-y-6">
      <Select
        label="Operation"
        name="listingType"
        placeholder="Sale or rent"
        options={listingTypeSchema.options.map((value) => ({
          value,
          label: listingTypeLabel(value),
        }))}
        defaultValue={values.listingType}
        errors={errors.listingType}
      />

      <fieldset
        aria-describedby={
          errors.propertyTypes ? "propertyTypes-error" : undefined
        }
      >
        <legend className="text-sm font-medium">Property types</legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          {propertyTypeSchema.options.map((type) => (
            <label key={type} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="propertyTypes"
                value={type}
                defaultChecked={values.propertyTypes.includes(type)}
                className="size-4 accent-emerald-700"
              />
              {propertyTypeLabel(type)}
            </label>
          ))}
        </div>
        {errors.propertyTypes && (
          <p id="propertyTypes-error" className="mt-1 text-sm text-red-600">
            {errors.propertyTypes[0]}
          </p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Min price (€)"
          name="minPrice"
          inputMode="numeric"
          maxLength={15}
          defaultValue={values.minPrice}
          errors={errors.minPrice}
        />
        <Field
          label="Max price (€)"
          name="maxPrice"
          inputMode="numeric"
          maxLength={15}
          hint="For rentals, the monthly rent."
          defaultValue={values.maxPrice}
          errors={errors.maxPrice}
        />
        <Field
          label="Bedrooms (min)"
          name="minBedrooms"
          inputMode="numeric"
          maxLength={10}
          defaultValue={values.minBedrooms}
          errors={errors.minBedrooms}
        />
        <Field
          label="Min area (m²)"
          name="minAreaM2"
          inputMode="numeric"
          maxLength={10}
          defaultValue={values.minAreaM2}
          errors={errors.minAreaM2}
        />
        <Field
          label="City"
          name="city"
          maxLength={100}
          hint="Full name, e.g. Barcelona"
          defaultValue={values.city}
          errors={errors.city}
        />
        <Select
          label="Province"
          name="province"
          placeholder="Any province"
          options={provinceOptions.map((name) => ({
            value: name,
            label: name,
          }))}
          defaultValue={values.province}
          errors={errors.province}
        />
      </div>
    </div>
  );
}
