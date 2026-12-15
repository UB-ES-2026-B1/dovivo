"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  DEFAULT_SORT,
  searchQuery,
  SORT_LABELS,
  sortParam,
  type SearchFormValues,
} from "~/app/_lib/search-filters";
import {
  type PropertySort,
  propertySortSchema,
} from "~/lib/validators/property";

/**
 * Sort selector of the listing (US-11.F1), shown next to the results counter. The order lives in
 * the URL with the filters (`?city=Reus&sort=price-asc`), so it survives a reload and a shared
 * link. Choosing an order reloads the list from the first page; "Load more" then continues in
 * that order, because the order is part of the `property.list` input.
 *
 * It is a plain GET form that carries the current filters as hidden fields, so it also works
 * without JavaScript: the "Sort" button is only there until the page is hydrated. With
 * JavaScript, changing the option is enough, and the focus stays on the select.
 */
export function SortSelect({ values }: { values: SearchFormValues }) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  // The option on screen. It changes at once, before the new list arrives.
  const [selected, setSelected] = useState(values.sort);
  // When the URL changes from outside (Back, a link, Clear filters), show its order.
  const [urlSort, setUrlSort] = useState(values.sort);
  if (urlSort !== values.sort) {
    setUrlSort(values.sort);
    setSelected(values.sort);
  }

  useEffect(() => setHydrated(true), []);

  // The filters go along as hidden fields, so the form without JavaScript keeps the search.
  const hiddenFields = [
    ...new URLSearchParams(searchQuery({ ...values, sort: DEFAULT_SORT })),
  ];

  function sortTo(sort: PropertySort) {
    setSelected(sort);
    const query = searchQuery({ ...values, sort });
    startTransition(() => {
      router.push(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    });
  }

  function handleChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const sort = propertySortSchema.options.find(
      (option) => sortParam(option) === event.target.value,
    );
    if (sort) sortTo(sort);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sortTo(selected);
  }

  return (
    <form
      method="get"
      action={pathname}
      aria-label="Sort listings"
      onSubmit={handleSubmit}
      className="flex flex-wrap items-center gap-2"
    >
      {hiddenFields.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label
        htmlFor="sort-select"
        className="text-sm font-medium text-slate-700"
      >
        Sort by
      </label>
      <select
        id="sort-select"
        name="sort"
        value={sortParam(selected)}
        onChange={handleChange}
        aria-describedby="sort-status"
        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700/30"
      >
        {propertySortSchema.options.map((sort) => (
          <option key={sort} value={sortParam(sort)}>
            {SORT_LABELS[sort]}
          </option>
        ))}
      </select>
      {!hydrated && (
        <button
          type="submit"
          className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-emerald-700 hover:text-emerald-700"
        >
          Sort
        </button>
      )}
      {/* Always in the page, so screen readers announce the text when it appears. */}
      <span
        id="sort-status"
        aria-live="polite"
        className="text-sm text-slate-500"
      >
        {isPending ? "Sorting…" : ""}
      </span>
    </form>
  );
}
