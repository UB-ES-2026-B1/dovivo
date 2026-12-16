"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { propertyTypeLabel } from "~/app/_lib/listing-text";
import {
  DEFAULT_SORT,
  filtersQuery,
  parsePropertyTypes,
  parseSearchParams,
  RESULTS_HEADING_ID,
  searchQuery,
  sortParam,
  type SearchFormValues,
} from "~/app/_lib/search-filters";
import { propertyTypeSchema } from "~/lib/validators/property";

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none";
const labelClass = "block text-sm font-medium text-slate-700";

function NumberField({
  label,
  name,
  defaultValue,
  placeholder = "Any",
}: {
  label: string;
  name: keyof SearchFormValues;
  defaultValue: string;
  placeholder?: string;
}) {
  const isPrice = name === "minPrice" || name === "maxPrice";
  return (
    <div>
      <label htmlFor={`filter-${name}`} className={labelClass}>
        {label}
      </label>
      <input
        id={`filter-${name}`}
        name={name}
        type="number"
        inputMode={isPrice ? "decimal" : "numeric"}
        min={0}
        step={isPrice ? "0.01" : 1}
        placeholder={placeholder}
        defaultValue={defaultValue}
        className={inputClass}
      />
    </div>
  );
}

/**
 * Search filters panel (US-10.F1). The filters live in the URL (US-10.F2): submitting the form
 * (the Search button or Enter in any field) writes them to the query string and the listing
 * below reloads without reloading the page. It is also a plain GET form, so it works without
 * JavaScript. When the URL changes from outside (Back, Clear filters, a link) the fields are
 * remounted with `key`, so they show that search; after a search from this form they are kept,
 * so nothing typed in the meantime is lost, and the focus moves to the results. A new search keeps
 * the chosen order (US-11), sent as a hidden field.
 */
export function SearchFiltersForm({
  values,
  clearHref,
  hasDefaults,
}: {
  values: SearchFormValues;
  /** The same page without filters, for "Clear filters". */
  clearHref: string;
  /**
   * Whether the bare page applies the user's preferences (US-15). Then an empty search sends
   * `all=1`, so it shows every home instead of the preferences again.
   */
  hasDefaults: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const query = searchQuery(values);
  // The order alone is not a filter: no "Clear filters", and changing it doesn't reset the fields.
  const onlyFilters = filtersQuery(values);
  const hasFilters = onlyFilters !== "";
  // Remounting the fields resets them to `values`. Only done when the filters in the URL change
  // from outside.
  const [fieldsKey, setFieldsKey] = useState(onlyFilters);
  // Searches sent from this form that haven't reached the URL yet, oldest first.
  const pendingSearches = useRef<string[]>([]);

  useEffect(() => {
    const index = pendingSearches.current.indexOf(query);
    if (index === -1) {
      // Changed from outside (Back, Clear filters, a link, the sort selector): show that search
      // in the fields. A new order alone keeps the same key, so nothing typed is lost.
      pendingSearches.current = [];
      setFieldsKey(onlyFilters);
      return;
    }
    // One of our searches is on screen. Don't reset the fields: the user may already be typing
    // the next search. Once the last one arrives, move the focus to the results.
    pendingSearches.current = pendingSearches.current.slice(index + 1);
    if (pendingSearches.current.length === 0) {
      document.getElementById(RESULTS_HEADING_ID)?.focus();
    }
  }, [query, onlyFilters]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // Same cleaning as the page: invalid values (e.g. a negative price) are left out of the URL.
    const { values: next } = parseSearchParams(
      Object.fromEntries(
        [...form.entries()].map(([key, value]) => [
          key,
          typeof value === "string" ? value : "",
        ]),
      ),
    );
    const nextQuery = searchQuery(next);
    const latest = pendingSearches.current.at(-1) ?? query;
    if (nextQuery === latest) return;
    pendingSearches.current.push(nextQuery);
    startTransition(() => {
      router.push(nextQuery ? `${pathname}?${nextQuery}` : pathname, {
        scroll: false,
      });
    });
  }

  return (
    <form
      role="search"
      aria-label="Search filters"
      method="get"
      onSubmit={handleSubmit}
      className="mb-8 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      {values.sort !== DEFAULT_SORT && (
        <input type="hidden" name="sort" value={sortParam(values.sort)} />
      )}
      {hasDefaults && <input type="hidden" name="all" value="1" />}
      <div key={fieldsKey} className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="filter-city" className={labelClass}>
            City
          </label>
          <input
            id="filter-city"
            name="city"
            type="search"
            maxLength={100}
            placeholder="Full name, e.g. Barcelona"
            defaultValue={values.city}
            className={inputClass}
          />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="filter-neighborhood" className={labelClass}>
            Neighbourhood
          </label>
          <input
            id="filter-neighborhood"
            name="neighborhood"
            type="search"
            maxLength={100}
            placeholder="Full name, e.g. Gràcia"
            defaultValue={values.neighborhood}
            className={inputClass}
          />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="filter-type" className={labelClass}>
            Property type
          </label>
          <select
            id="filter-type"
            name="type"
            defaultValue={values.type}
            className={inputClass}
          >
            <option value="">Any type</option>
            {/* Several types only come from a saved search (US-16). */}
            {values.type.includes(",") && (
              <option value={values.type}>
                {parsePropertyTypes(values.type)
                  .map(propertyTypeLabel)
                  .join(" or ")}
              </option>
            )}
            {propertyTypeSchema.options.map((type) => (
              <option key={type} value={type}>
                {propertyTypeLabel(type)}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 flex items-end sm:col-span-1">
          <label className="flex items-center gap-2 py-2 text-sm font-medium text-slate-700">
            <input
              name="parking"
              type="checkbox"
              value="1"
              defaultChecked={values.parking}
              className="h-4 w-4 accent-emerald-700"
            />
            With parking
          </label>
        </div>

        <NumberField
          label="Min price (€)"
          name="minPrice"
          defaultValue={values.minPrice}
        />
        <NumberField
          label="Max price (€)"
          name="maxPrice"
          defaultValue={values.maxPrice}
        />
        <NumberField
          label="Bedrooms (min)"
          name="bedrooms"
          defaultValue={values.bedrooms}
        />
        <NumberField
          label="Bathrooms (min)"
          name="bathrooms"
          defaultValue={values.bathrooms}
        />
        <NumberField
          label="Min area (m²)"
          name="minArea"
          defaultValue={values.minArea}
        />
        <NumberField
          label="Max area (m²)"
          name="maxArea"
          defaultValue={values.maxArea}
        />
        {/* Only comes from a saved search or a link (US-16): shown so it can be removed. */}
        {values.province && (
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="filter-province" className={labelClass}>
              Province
            </label>
            <select
              id="filter-province"
              name="province"
              defaultValue={values.province}
              className={inputClass}
            >
              <option value="">Any province</option>
              <option value={values.province}>{values.province}</option>
            </select>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-emerald-700 px-5 py-2 font-medium text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? "Searching…" : "Search"}
        </button>
        {hasFilters && (
          <Link
            href={clearHref}
            scroll={false}
            className="text-sm font-medium text-slate-600 hover:text-emerald-700"
          >
            Clear filters
          </Link>
        )}
      </div>
    </form>
  );
}
