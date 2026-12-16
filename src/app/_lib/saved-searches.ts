import { z } from "zod";

import {
  readPreferenceForm,
  toPreferenceFormValues,
  type PreferenceFormErrors,
  type PreferenceFormValues,
} from "~/app/_lib/preferences";
import { parseWholeNumber } from "~/app/_lib/property-form";
import {
  DEFAULT_SORT,
  parseSearchParams,
  priceText,
  searchQuery,
  type RawSearchParams,
} from "~/app/_lib/search-filters";
import { setPreferenceSchema } from "~/lib/validators/preference";
import {
  listingTypeSchema,
  savedSearchFiltersSchema,
  type SavedSearchFilters,
} from "~/lib/validators/property";
import {
  createSavedSearchSchema,
  savedSearchListSchema,
  type CreateSavedSearchInput,
  type SavedSearchListInput,
} from "~/lib/validators/saved-search";

/**
 * Saved searches (US-16): the links between the listing and /saved-searches, and the forms.
 * Kept free of React so it can be unit tested.
 */

/** The alert emails link here (docs/api.md), so the path can't change on its own. */
export const SAVED_SEARCHES_PATH = "/saved-searches";
export const NEW_SAVED_SEARCH_PATH = `${SAVED_SEARCHES_PATH}/new`;
export const editSavedSearchHref = (id: string) =>
  `${SAVED_SEARCHES_PATH}/${encodeURIComponent(id)}/edit`;
export const deleteSavedSearchHref = (id: string) =>
  `${SAVED_SEARCHES_PATH}/${encodeURIComponent(id)}/delete`;

export function loginUrl(callbackUrl: string): string {
  return `/login?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

export const NAME_MAX_LENGTH = 100;

// --- Filters in the URL ---

/** Filters as the listing pages write them in the URL, except the operation (it's the path). */
function listingQuery(filters: SavedSearchFilters): string {
  const text = (value: number | string | undefined) =>
    value === undefined ? "" : String(value);
  // A single type wins over the list, as in `property.list`.
  const types = filters.propertyType
    ? [filters.propertyType]
    : (filters.propertyTypes ?? []);

  return searchQuery({
    city: text(filters.city),
    neighborhood: text(filters.neighborhood),
    province: text(filters.province),
    type: types.join(","),
    minPrice: priceText(filters.minPriceCents),
    maxPrice: priceText(filters.maxPriceCents),
    bedrooms: text(filters.minBedrooms),
    bathrooms: text(filters.minBathrooms),
    minArea: text(filters.minAreaM2),
    maxArea: text(filters.maxAreaM2),
    parking: filters.hasParking === true,
    sort: DEFAULT_SORT,
    showAll: false,
  });
}

/** Strip presentation options and minima that don't narrow the listing. Zero maxima still count. */
function effectiveFilters(input: SavedSearchFilters): SavedSearchFilters {
  const filters = savedSearchFiltersSchema.parse(input);
  if (!filters.minBedrooms) delete filters.minBedrooms;
  if (!filters.minBathrooms) delete filters.minBathrooms;
  if (!filters.minAreaM2) delete filters.minAreaM2;
  if (!filters.minPriceCents) delete filters.minPriceCents;
  if (!filters.hasParking) delete filters.hasParking;
  return filters;
}

export function hasFilters(filters: SavedSearchFilters): boolean {
  return Object.values(effectiveFilters(filters)).some((value) =>
    Array.isArray(value) ? value.length > 0 : value !== undefined,
  );
}

function areaRangeError({ minAreaM2, maxAreaM2 }: SavedSearchFilters) {
  if (
    minAreaM2 !== undefined &&
    maxAreaM2 !== undefined &&
    minAreaM2 > maxAreaM2
  ) {
    return "Maximum area must be at least the minimum area.";
  }
}

/** Reuse the preference form's price validation when creating a search directly from a URL. */
export function searchRangeError(
  filters: SavedSearchFilters,
): string | undefined {
  const { minPriceCents, maxPriceCents } = filters;
  const price = setPreferenceSchema.safeParse({ minPriceCents, maxPriceCents });
  return price.success
    ? areaRangeError(filters)
    : price.error.issues[0]?.message;
}

/**
 * The listing page with the filters of a saved search. Without any other filter it needs `all=1`:
 * the bare page would apply the user's preferences (US-15), which are not part of this search.
 */
export function openSearchHref(filters: SavedSearchFilters): string {
  const path =
    filters.listingType === "SALE"
      ? "/buy"
      : filters.listingType === "RENT"
        ? "/rent"
        : "/";
  return `${path}?${listingQuery(filters) || "all=1"}`;
}

/** The filters and the operation as one query string, read back by `readSearchToSave`. */
export function searchToSaveQuery(filters: SavedSearchFilters): string {
  const params = new URLSearchParams(listingQuery(effectiveFilters(filters)));
  if (filters.listingType) {
    params.set("operation", filters.listingType.toLowerCase());
  }
  return params.toString();
}

/**
 * "Save this search": the form with the search in its URL, so it's still there after signing in
 * or creating an account.
 */
export function saveSearchHref(filters: SavedSearchFilters): string {
  return `${NEW_SAVED_SEARCH_PATH}?${searchToSaveQuery(filters)}`;
}

/** The filters in the URL of the "Save this search" form, cleaned like the listing ones. */
export function readSearchToSave(raw: RawSearchParams): SavedSearchFilters {
  // The order isn't part of a saved search.
  const { filters } = parseSearchParams({ ...raw, sort: undefined });
  const operation = [raw.operation].flat()[0]?.toUpperCase();
  const listingType = listingTypeSchema.safeParse(operation);
  return effectiveFilters({
    ...(listingType.success ? { listingType: listingType.data } : {}),
    ...filters,
  });
}

// --- Pages of the list ---

type SavedSearchCursor = NonNullable<SavedSearchListInput["cursor"]>;

/** `?after=<date>_<id>`: where the next page of saved searches starts. */
export function nextPageHref({ createdAt, id }: SavedSearchCursor): string {
  const after = `${createdAt.toISOString()}_${id}`;
  return `${SAVED_SEARCHES_PATH}?${new URLSearchParams({ after }).toString()}`;
}

/** Reads `?after=`. Anything invalid is the first page. */
export function readPageCursor(
  after: string | string[] | undefined,
): SavedSearchCursor | undefined {
  if (typeof after !== "string") return undefined;
  const separator = after.indexOf("_");
  const parsed = savedSearchListSchema.safeParse({
    cursor: {
      createdAt: new Date(after.slice(0, separator)),
      id: after.slice(separator + 1),
    },
  });
  return parsed.success ? parsed.data.cursor : undefined;
}

/** Confirmation after coming back to the list (`?done=`). */
export function savedSearchesNotice(
  done: string | string[] | undefined,
): string | null {
  if (done === "updated") return "Search updated.";
  if (done === "deleted") return "Search deleted.";
  return null;
}

// --- Forms ---

const nameSchema = z
  .string()
  .trim()
  .min(1, "Give the search a name")
  .max(NAME_MAX_LENGTH, `Use at most ${NAME_MAX_LENGTH} characters`);

const textOf = (form: FormData, field: string): string => {
  const value = form.get(field);
  return typeof value === "string" ? value.trim() : "";
};

/** Reads the name on its own, for the "Save this search" form. */
export function readSearchName(
  form: FormData,
): { name: string; error?: undefined } | { name: string; error: string[] } {
  const name = textOf(form, "name");
  const parsed = nameSchema.safeParse(name);
  return parsed.success
    ? { name }
    : { name, error: parsed.error.issues.map((issue) => issue.message) };
}

/** A suggested name, from the filters in words, cut to the length the API accepts. */
export function suggestedName(description: string[]): string {
  const name = description.join(", ").replace(/\s+/g, " ");
  return name.length <= NAME_MAX_LENGTH
    ? name
    : `${name.slice(0, NAME_MAX_LENGTH - 1).trimEnd()}…`;
}

/** What the edit form shows: the preference fields plus the filters only a search has. */
export type SavedSearchFormValues = PreferenceFormValues & {
  name: string;
  alertsEnabled: boolean;
  neighborhood: string;
  minBathrooms: string;
  maxAreaM2: string;
  hasParking: boolean;
};

export type SavedSearchFormErrors = PreferenceFormErrors &
  Partial<
    Record<
      "name" | "neighborhood" | "minBathrooms" | "maxAreaM2" | "filters",
      string[]
    >
  >;

/** The edit form filled in. Filters that are no longer valid (`null`) start empty. */
export function toSavedSearchFormValues(saved: {
  name: string;
  alertsEnabled: boolean;
  filters: SavedSearchFilters | null;
}): SavedSearchFormValues {
  const { propertyType, propertyTypes, ...filters } = saved.filters ?? {};
  const text = (value: number | string | undefined) =>
    value === undefined ? "" : String(value);
  return {
    ...toPreferenceFormValues({
      ...filters,
      propertyTypes: propertyType ? [propertyType] : propertyTypes,
    }),
    name: saved.name,
    alertsEnabled: saved.alertsEnabled,
    neighborhood: text(filters.neighborhood),
    minBathrooms: text(filters.minBathrooms),
    maxAreaM2: text(filters.maxAreaM2),
    hasParking: filters.hasParking === true,
  };
}

/** API errors as form errors. Those inside `filters` come together, so they go on the form. */
export function toSavedSearchFormErrors(
  apiErrors: Partial<Record<string, string[] | undefined>>,
): SavedSearchFormErrors {
  const errors: SavedSearchFormErrors = {};
  if (apiErrors.name?.length) errors.name = apiErrors.name;
  if (apiErrors.filters?.length) errors.filters = apiErrors.filters;
  return errors;
}

export type ReadSavedSearchFormResult =
  | {
      values: SavedSearchFormValues;
      input: CreateSavedSearchInput;
      fieldErrors?: undefined;
    }
  | {
      values: SavedSearchFormValues;
      input?: undefined;
      fieldErrors: SavedSearchFormErrors;
    };

/**
 * Reads the edit form and validates it with the API schemas. A search needs at least one filter:
 * repairing one that is no longer valid by only pressing "Save" would otherwise turn it into an
 * alert for every home.
 */
export function readSavedSearchForm(form: FormData): ReadSavedSearchFormResult {
  const base = readPreferenceForm(form);
  const { name, error: nameError } = readSearchName(form);
  const values: SavedSearchFormValues = {
    ...base.values,
    name,
    alertsEnabled: form.get("alertsEnabled") === "on",
    neighborhood: textOf(form, "neighborhood"),
    minBathrooms: textOf(form, "minBathrooms"),
    maxAreaM2: textOf(form, "maxAreaM2"),
    hasParking: form.get("hasParking") === "on",
  };

  const fieldErrors: SavedSearchFormErrors = { ...base.fieldErrors };
  if (nameError) fieldErrors.name = nameError;

  const numberOf = (field: "minBathrooms" | "maxAreaM2") => {
    const parsed = parseWholeNumber(values[field]);
    if (parsed.ok) return parsed.value;
    fieldErrors[field] = [parsed.error];
    return undefined;
  };
  const extra = savedSearchFiltersSchema
    .pick({
      neighborhood: true,
      minBathrooms: true,
      maxAreaM2: true,
      hasParking: true,
    })
    .safeParse({
      neighborhood: values.neighborhood || undefined,
      minBathrooms: numberOf("minBathrooms"),
      maxAreaM2: numberOf("maxAreaM2"),
      hasParking: values.hasParking || undefined,
    });
  if (!extra.success) {
    Object.assign(fieldErrors, extra.error.flatten().fieldErrors);
  }

  const { propertyTypes, ...rest } = base.input ?? {};
  const filters = effectiveFilters({
    ...rest,
    ...(propertyTypes?.length ? { propertyTypes } : {}),
    ...(extra.success ? extra.data : {}),
  });
  const areaError = areaRangeError(filters);
  if (areaError) fieldErrors.maxAreaM2 = [areaError];
  if (Object.keys(fieldErrors).length === 0 && !hasFilters(filters)) {
    fieldErrors.filters = ["Choose at least one filter."];
  }
  if (Object.keys(fieldErrors).length > 0) return { values, fieldErrors };

  return {
    values,
    input: createSavedSearchSchema.parse({
      name,
      filters,
      alertsEnabled: values.alertsEnabled,
    }),
  };
}
