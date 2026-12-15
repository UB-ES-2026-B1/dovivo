import { normalizeSearchText } from "~/lib/search-text";
import {
  DB_INT_MAX,
  type PropertyFilters,
  type PropertySort,
  propertyFiltersSchema,
  propertySortSchema,
  propertyTypeSchema,
} from "~/lib/validators/property";

/**
 * Search filters and order in the URL (US-10.F2, US-11.F1). The query string is the single source
 * of truth: the filter form and the sort selector write it, the listing pages read it, and a
 * shared link opens the same search in the same order.
 *
 * Kept free of React so it can be unit tested. Anything invalid in the URL (a typo, a negative
 * price, text with no letters) is dropped instead of being sent: `property.list` would answer
 * BAD_REQUEST and the page would break.
 */

type PropertyType = (typeof propertyTypeSchema.options)[number];

/** What the filter form shows. Strings, as in the inputs; `""` means "any". */
export type SearchFormValues = {
  city: string;
  neighborhood: string;
  /** Only comes from a saved search or a link (US-16): exact name, as stored in the listings. */
  province: string;
  /** One type, or several separated by commas (`APARTMENT,HOUSE`, from a saved search). */
  type: string;
  minPrice: string;
  maxPrice: string;
  bedrooms: string;
  bathrooms: string;
  minArea: string;
  maxArea: string;
  parking: boolean;
  /** Order of the results (US-11). `NEWEST` is the default and is left out of the URL. */
  sort: PropertySort;
  /**
   * `?all=1`: the user asked for every home, so the saved preferences (US-15) are not applied.
   * Only means something without filters: a search never uses the preferences.
   */
  showAll: boolean;
};

/** The `property.list` filters a search adds; the operation comes from the page (/buy, /rent). */
export type SearchFilters = Pick<
  PropertyFilters,
  | "city"
  | "neighborhood"
  | "province"
  | "propertyType"
  | "propertyTypes"
  | "minPriceCents"
  | "maxPriceCents"
  | "minBedrooms"
  | "minBathrooms"
  | "minAreaM2"
  | "maxAreaM2"
  | "hasParking"
  | "sort"
>;

export type RawSearchParams = Record<string, string | string[] | undefined>;

const MAX_TEXT_LENGTH = 100;
/** Longest number kept from the URL; longer ones lose precision as a JS number. */
const MAX_DIGITS = 15;

const first = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/** A whole number of 0 or more written with digits only (`"007"` → `"7"`), or `""`. */
function wholeNumber(value: string): string {
  if (!/^\d+$/.test(value) || value.length > MAX_DIGITS) return "";
  return String(Number(value));
}

/** Use decimal text for URLs and form fields, keeping the underlying prices in integer cents. */
export function priceText(cents: number | undefined): string {
  if (cents === undefined) return "";
  const fraction = cents % 100;
  const euros = String(Math.floor(cents / 100));
  return fraction ? `${euros}.${String(fraction).padStart(2, "0")}` : euros;
}

function priceParam(value: string): string {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return "";
  const [whole = "", fraction = ""] = value.split(".");
  const euros = wholeNumber(whole);
  if (!euros || !Number(fraction)) return euros;
  return `${euros}.${fraction.padEnd(2, "0")}`;
}

/** Location text the API accepts: at most 100 characters and some letter or number. */
function locationText(value: string): string {
  if (value.length > MAX_TEXT_LENGTH) return "";
  return normalizeSearchText(value) === "" ? "" : value;
}

/** The default order (`property.list` uses it when `sort` is left out). */
export const DEFAULT_SORT: PropertySort = "NEWEST";

/** Labels of the sort selector, in the order it shows them (US-11.F1). */
export const SORT_LABELS: Record<PropertySort, string> = {
  NEWEST: "Newest",
  PRICE_ASC: "Lowest price",
  PRICE_DESC: "Highest price",
  AREA_DESC: "Most m²",
};

/** How an order is written in the URL: `PRICE_ASC` → `price-asc`. */
export function sortParam(sort: PropertySort): string {
  return sort.toLowerCase().replace("_", "-");
}

/** Reads `?sort=` (`price-asc`, also `PRICE_ASC`). Anything else is the default order. */
function sortValue(value: string): PropertySort {
  const upper = value.toUpperCase().replace("-", "_");
  return (
    propertySortSchema.options.find((option) => option === upper) ??
    DEFAULT_SORT
  );
}

/** The valid types in `apartment,house`, without repeats and always in the same order. */
export function parsePropertyTypes(value: string): PropertyType[] {
  const wanted = value.split(",").map((type) => type.trim().toUpperCase());
  return propertyTypeSchema.options.filter((type) => wanted.includes(type));
}

/** Province name the API accepts (`%`, `_` and `\` are refused), or `""`. */
function provinceName(value: string): string {
  return propertyFiltersSchema.shape.province.safeParse(value).success
    ? value
    : "";
}

/**
 * The number for the API, capped at the largest value an `Int` column holds (`DB_INT_MAX`).
 * Capping instead of dropping keeps the meaning: a minimum price of 999,999,999 € finds nothing,
 * and a huge maximum is the same as no maximum.
 */
const toNumber = (value: string): number | undefined =>
  value === "" ? undefined : Math.min(Number(value), DB_INT_MAX);

function toCents(value: string): number | undefined {
  if (!value) return undefined;
  const [euros, fraction = "00"] = value.split(".");
  return toNumber(`${euros}${fraction}`);
}

/**
 * Reads the filters from the URL (`searchParams` of a page, or a submitted form). Returns the
 * values for the form and the filters for `property.list`, both already cleaned.
 */
export function parseSearchParams(raw: RawSearchParams): {
  values: SearchFormValues;
  filters: SearchFilters;
} {
  const types = parsePropertyTypes(first(raw.type));
  const values: SearchFormValues = {
    city: locationText(first(raw.city)),
    neighborhood: locationText(first(raw.neighborhood)),
    province: provinceName(first(raw.province)),
    type: types.join(","),
    minPrice: priceParam(first(raw.minPrice)),
    maxPrice: priceParam(first(raw.maxPrice)),
    bedrooms: wholeNumber(first(raw.bedrooms)),
    bathrooms: wholeNumber(first(raw.bathrooms)),
    minArea: wholeNumber(first(raw.minArea)),
    maxArea: wholeNumber(first(raw.maxArea)),
    parking: ["1", "true", "on"].includes(first(raw.parking).toLowerCase()),
    sort: sortValue(first(raw.sort)),
    showAll: ["1", "true", "on"].includes(first(raw.all).toLowerCase()),
  };

  const filters: SearchFilters = {
    city: values.city || undefined,
    neighborhood: values.neighborhood || undefined,
    province: values.province || undefined,
    propertyType: types.length === 1 ? types[0] : undefined,
    propertyTypes: types.length > 1 ? types : undefined,
    minPriceCents: toCents(values.minPrice),
    maxPriceCents: toCents(values.maxPrice),
    minBedrooms: toNumber(values.bedrooms),
    minBathrooms: toNumber(values.bathrooms),
    minAreaM2: toNumber(values.minArea),
    maxAreaM2: toNumber(values.maxArea),
    // Only `true` filters; an unticked box means "don't care".
    hasParking: values.parking || undefined,
    // The default order is left out, so its query key is the same as before US-11.
    sort: values.sort === DEFAULT_SORT ? undefined : values.sort,
  };

  // Leave out the filters that aren't set, so the query key is the same as without them.
  for (const key of Object.keys(filters) as (keyof SearchFilters)[]) {
    if (filters[key] === undefined) delete filters[key];
  }

  return { values, filters };
}

/** Order of the parameters in the URL, so the same search always gives the same link. */
const URL_KEYS = [
  "city",
  "neighborhood",
  "province",
  "type",
  "minPrice",
  "maxPrice",
  "bedrooms",
  "bathrooms",
  "minArea",
  "maxArea",
] as const;

/**
 * Query string for the form values, without `?`. Empty fields and the default order are left out,
 * and the order goes last: `city=Reus&parking=1&sort=price-asc`. `all=1` is only written when
 * there are no filters.
 */
export function searchQuery(values: SearchFormValues): string {
  const params = new URLSearchParams();
  for (const key of URL_KEYS) {
    const value = values[key];
    if (value !== "")
      params.set(key, key === "type" ? value.toLowerCase() : value);
  }
  if (values.parking) params.set("parking", "1");
  if (values.showAll && params.toString() === "") params.set("all", "1");
  if (values.sort !== DEFAULT_SORT) params.set("sort", sortParam(values.sort));
  return params.toString();
}

/** The same query without the order or `all=1`: what the filters alone ask for. */
export function filtersQuery(values: SearchFormValues): string {
  return searchQuery({ ...values, sort: DEFAULT_SORT, showAll: false });
}

/**
 * "Clear filters" link: the page with no filters but in the same order, since clearing the
 * filters doesn't mean the user wants another order. With `showAll` it also leaves out the saved
 * preferences (US-15), which the bare page would apply again.
 */
export function clearFiltersHref(
  pathname: string,
  sort: PropertySort | undefined,
  showAll = false,
): string {
  const params = new URLSearchParams();
  if (showAll) params.set("all", "1");
  if (sort && sort !== DEFAULT_SORT) params.set("sort", sortParam(sort));
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * The query string a page received, rebuilt in the order it came. Compared with `searchQuery`
 * to send a messy URL (empty fields, upper-case type, invalid values) to the clean one.
 */
export function receivedQuery(raw: RawSearchParams): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) params.append(key, item);
    }
  }
  return params.toString();
}

const SEARCH_FILTER_KEYS = [
  "city",
  "province",
  "neighborhood",
  "propertyType",
  "propertyTypes",
  "minPriceCents",
  "maxPriceCents",
  "minBedrooms",
  "minBathrooms",
  "minAreaM2",
  "maxAreaM2",
  "hasParking",
] as const satisfies readonly (keyof PropertyFilters)[];

/**
 * Whether any search filter is set. The operation (/buy, /rent), the order and the paging don't
 * count: without filters, an empty list is "no homes yet", not "relax your filters".
 */
export function hasSearchFilters(filters: Partial<PropertyFilters>): boolean {
  return SEARCH_FILTER_KEYS.some((key) => filters[key] !== undefined);
}

/** Id of the (visually hidden) results heading, focused after a search. */
export const RESULTS_HEADING_ID = "search-results";

/** Results counter (US-10.F3): "1 result", "1,234 results". */
export function resultsCountLabel(total: number): string {
  return `${total.toLocaleString("en-US")} ${total === 1 ? "result" : "results"}`;
}

/** Shown when a search finds nothing (US-10.F3): suggests relaxing the filters. */
export const NO_SEARCH_RESULTS_MESSAGE =
  "No listings match these filters. Try a wider price range, fewer bedrooms or another location.";
