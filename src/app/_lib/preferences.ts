import { listingTypeLabel, propertyTypeLabel } from "~/app/_lib/listing-text";
import { parseEuros, parseWholeNumber } from "~/app/_lib/property-form";
import { priceText } from "~/app/_lib/search-filters";
import { formatPrice } from "~/lib/format";
import {
  setPreferenceSchema,
  type SetPreferenceInput,
} from "~/lib/validators/preference";
import {
  type PropertyFilters,
  type SavedSearchFilters,
} from "~/lib/validators/property";

/**
 * Search preferences (US-15): the form at /preferences and how the saved filters are applied to
 * the public listing. Kept free of React so it can be unit tested.
 */

/** What the form shows, as typed by the user. `""` (or no types) means "any". */
export type PreferenceFormValues = {
  listingType: string;
  propertyTypes: string[];
  minPrice: string;
  maxPrice: string;
  minBedrooms: string;
  minAreaM2: string;
  city: string;
  province: string;
};

export type PreferenceFormField = keyof PreferenceFormValues;
export type PreferenceFormErrors = Partial<
  Record<PreferenceFormField, string[]>
>;

const TEXT_FIELDS = [
  "listingType",
  "minPrice",
  "maxPrice",
  "minBedrooms",
  "minAreaM2",
  "city",
  "province",
] as const satisfies readonly PreferenceFormField[];

/** The form filled in with the saved preferences: prices back in euros, `""` for what isn't set. */
export function toPreferenceFormValues(
  saved: SetPreferenceInput,
): PreferenceFormValues {
  const text = (value: number | string | undefined) =>
    value === undefined ? "" : String(value);
  return {
    listingType: text(saved.listingType),
    propertyTypes: saved.propertyTypes ?? [],
    minPrice: priceText(saved.minPriceCents),
    maxPrice: priceText(saved.maxPriceCents),
    minBedrooms: text(saved.minBedrooms),
    minAreaM2: text(saved.minAreaM2),
    city: text(saved.city),
    province: text(saved.province),
  };
}

/** API errors (keyed by the API field names) as form errors: only the prices change name. */
export function toPreferenceFormErrors(
  apiErrors: Partial<Record<string, string[] | undefined>>,
): PreferenceFormErrors {
  const { minPriceCents, maxPriceCents, ...rest } = apiErrors;
  const errors: PreferenceFormErrors = {};
  for (const [key, messages] of Object.entries({
    ...rest,
    minPrice: minPriceCents,
    maxPrice: maxPriceCents,
  })) {
    if (messages?.length) errors[key as PreferenceFormField] = messages;
  }
  return errors;
}

/** Two decimal places are unambiguous alongside grouped whole euros such as "1.500". */
function parsePriceLimit(text: string): ReturnType<typeof parseEuros> {
  const match = /^(\d+)[.,](\d{2})$/.exec(text);
  if (!match) return parseEuros(text);
  return { ok: true, value: Number(`${match[1]}${match[2]}`) };
}

export type ReadPreferenceFormResult =
  | {
      values: PreferenceFormValues;
      input: SetPreferenceInput;
      fieldErrors?: undefined;
    }
  | {
      values: PreferenceFormValues;
      input?: undefined;
      fieldErrors: PreferenceFormErrors;
    };

/**
 * Reads the preferences form and validates it with the same schema as `preference.set`. Returns
 * the values as typed (to show the form again) and, when everything is valid, the API input.
 */
export function readPreferenceForm(form: FormData): ReadPreferenceFormResult {
  const values = toPreferenceFormValues({});
  for (const field of TEXT_FIELDS) {
    const value = form.get(field);
    values[field] = typeof value === "string" ? value.trim() : "";
  }
  values.propertyTypes = form
    .getAll("propertyTypes")
    .filter((value) => typeof value === "string");

  const parseErrors: PreferenceFormErrors = {};
  const numberOf = (
    field: PreferenceFormField,
    parsed: ReturnType<typeof parseWholeNumber>,
  ) => {
    if (parsed.ok) return parsed.value;
    parseErrors[field] = [parsed.error];
    return undefined;
  };
  // A minimum of 0 is the same as no minimum (docs/api.md), so it isn't saved as a preference.
  const minimum = (value: number | undefined) =>
    value === 0 ? undefined : value;

  const parsed = setPreferenceSchema.safeParse({
    listingType: values.listingType || undefined,
    propertyTypes: values.propertyTypes,
    minPriceCents: minimum(
      numberOf("minPrice", parsePriceLimit(values.minPrice)),
    ),
    maxPriceCents: numberOf("maxPrice", parsePriceLimit(values.maxPrice)),
    minBedrooms: minimum(
      numberOf("minBedrooms", parseWholeNumber(values.minBedrooms)),
    ),
    minAreaM2: minimum(
      numberOf("minAreaM2", parseWholeNumber(values.minAreaM2)),
    ),
    city: values.city || undefined,
    province: values.province || undefined,
  });

  if (parsed.success && Object.keys(parseErrors).length === 0) {
    return { values, input: parsed.data };
  }
  return {
    values,
    fieldErrors: {
      ...(parsed.success
        ? {}
        : toPreferenceFormErrors(parsed.error.flatten().fieldErrors)),
      ...parseErrors,
    },
  };
}

/** The filters that are actually set: no `undefined` keys and no empty list of types. */
function setFilters(filters: SetPreferenceInput): SetPreferenceInput {
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value !== undefined,
    ),
  );
}

/** Whether the user has saved any preference. */
export function hasPreferences(saved: SetPreferenceInput): boolean {
  return Object.keys(setFilters(saved)).length > 0;
}

/**
 * The saved filters a listing page applies by default. On /buy and /rent the page decides the
 * operation, so the saved one is left out; if it is the other one, the prices are left out too,
 * because a monthly rent says nothing about a sale price. `{}` when nothing is left to apply.
 */
export function defaultFiltersFor(
  pageListingType: PropertyFilters["listingType"],
  saved: SetPreferenceInput,
): SetPreferenceInput {
  const filters = setFilters(saved);
  if (!pageListingType) return filters;

  const { listingType, minPriceCents, maxPriceCents, ...rest } = filters;
  if (listingType && listingType !== pageListingType) return rest;
  return setFilters({ ...rest, minPriceCents, maxPriceCents });
}

/**
 * Filters in words, for the preferences notice and the saved searches (US-16):
 * `["For rent", "Up to 900 €", "2+ bedrooms", "Reus"]`.
 */
export function describeFilters(filters: SavedSearchFilters): string[] {
  const {
    listingType,
    propertyType,
    propertyTypes = [],
    minPriceCents: min,
    maxPriceCents: max,
    minBedrooms,
    minBathrooms,
    minAreaM2,
    maxAreaM2,
    hasParking,
    neighborhood,
    city,
    province,
  } = filters;

  const parts: string[] = [];
  if (listingType) parts.push(listingTypeLabel(listingType));
  // As in `property.list`, a single type wins over the list.
  const types = propertyType ? [propertyType] : propertyTypes;
  if (types.length > 0) parts.push(types.map(propertyTypeLabel).join(" or "));
  if (min !== undefined && max !== undefined) {
    parts.push(`${formatPrice(min)} to ${formatPrice(max)}`);
  } else if (min !== undefined) {
    parts.push(`From ${formatPrice(min)}`);
  } else if (max !== undefined) {
    parts.push(`Up to ${formatPrice(max)}`);
  }
  if (minBedrooms !== undefined) {
    parts.push(`${minBedrooms}+ bedrooms`);
  }
  if (minBathrooms !== undefined) parts.push(`${minBathrooms}+ bathrooms`);
  if (minAreaM2 !== undefined && maxAreaM2 !== undefined) {
    parts.push(`${minAreaM2} to ${maxAreaM2} m²`);
  } else if (minAreaM2 !== undefined) {
    parts.push(`${minAreaM2}+ m²`);
  } else if (maxAreaM2 !== undefined) {
    parts.push(`Up to ${maxAreaM2} m²`);
  }
  if (hasParking) parts.push("With parking");
  if (neighborhood) parts.push(neighborhood);
  if (city) parts.push(city);
  if (province) parts.push(`${province} (province)`);
  return parts;
}
