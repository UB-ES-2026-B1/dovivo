import { Field } from "~/app/_components/form-field";
import { Select } from "~/app/_components/property-form-fields";
import { listingTypeLabel, propertyTypeLabel } from "~/app/_lib/listing-text";
import {
  type PreferenceFormErrors,
  type PreferenceFormValues,
} from "~/app/_lib/preferences";
import {
  listingTypeSchema,
  propertyTypeSchema,
} from "~/lib/validators/property";

/**
 * The fields of the search preferences (US-15), reused to edit a saved search (US-16). Only the
 * fields: the form around them decides what happens on submit.
 */
export function PreferenceFields({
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
          inputMode="decimal"
          hint="For cents, use two digits, e.g. 900.50."
          maxLength={15}
          defaultValue={values.minPrice}
          errors={errors.minPrice}
        />
        <Field
          label="Max price (€)"
          name="maxPrice"
          inputMode="decimal"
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
