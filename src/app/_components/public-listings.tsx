import Link from "next/link";
import { redirect } from "next/navigation";

import { ListingTypeTabs } from "~/app/_components/listing-type-tabs";
import { PreferencesNotice } from "~/app/_components/preferences-notice";
import { type PropertyFeedFilters } from "~/app/_components/property-feed";
import { PropertyList } from "~/app/_components/property-list";
import { SearchFiltersForm } from "~/app/_components/search-filters-form";
import { SortSelect } from "~/app/_components/sort-select";
import { secondaryActionClass } from "~/app/_lib/action-styles";
import { defaultFiltersFor, hasPreferences } from "~/app/_lib/preferences";
import {
  clearFiltersHref,
  filtersQuery,
  parseSearchParams,
  receivedQuery,
  RESULTS_HEADING_ID,
  searchQuery,
  type RawSearchParams,
} from "~/app/_lib/search-filters";
import {
  hasFilters,
  SAVED_SEARCHES_PATH,
  saveSearchHref,
  searchRangeError,
} from "~/app/_lib/saved-searches";
import { auth } from "~/server/auth";
import { api } from "~/trpc/server";

/**
 * Operation selector, search filters, sort selector and grid, shared by the home page, /buy and
 * /rent (US-09, US-10, US-11). The filters and the order come from the URL, so a search can be
 * shared.
 *
 * A signed-in user who hasn't searched for anything sees the homes that match their saved
 * preferences (US-15), with a notice to see them all (`?all=1`). A search, also a shared link,
 * only uses its own filters.
 *
 * The list is not wrapped in <Suspense>: a streamed boundary leaves the skeleton on screen when
 * JavaScript is off, because the script that swaps in the cards never runs. The first page takes
 * a few milliseconds, so the page simply waits for it. With JavaScript, a new search or order
 * keeps the current cards on screen while the new ones load ("Searching…" / "Sorting…").
 */
export async function PublicListings({
  listingType,
  path,
  searchParams,
}: {
  listingType: PropertyFeedFilters["listingType"];
  /** The page's own path, for the redirect to the clean URL. */
  path: "/" | "/buy" | "/rent";
  searchParams: RawSearchParams;
}) {
  const { values, filters } = parseSearchParams(searchParams);
  const query = searchQuery(values);

  // Without JavaScript the forms send every field, also the empty ones (`?city=x&minPrice=&…`),
  // and a link can carry invalid values. Send those to the clean URL, the one that gets shared.
  if (receivedQuery(searchParams) !== query) {
    redirect(query ? `${path}?${query}` : path);
  }

  const session = await auth();
  const saved = session ? await api.preference.get() : {};
  const defaults = defaultFiltersFor(listingType, saved);
  const hasDefaults = hasPreferences(defaults);
  const isSearch = filtersQuery(values) !== "";
  const applyDefaults = hasDefaults && !isSearch && !values.showAll;

  // With defaults, the bare page would apply them again: "no filters" has to say so in the URL.
  const clearHref = clearFiltersHref(path, values.sort, hasDefaults);

  const activeFilters = {
    listingType,
    ...(applyDefaults ? defaults : {}),
    ...filters,
  };
  const rangeError = searchRangeError(activeFilters);

  return (
    <section aria-label="Listings">
      <ListingTypeTabs active={listingType} query={query} />
      <SearchFiltersForm
        values={values}
        clearHref={clearHref}
        hasDefaults={hasDefaults}
      />
      {session && !isSearch && (
        <PreferencesNotice
          defaults={defaults}
          applied={applyDefaults}
          hasSaved={hasPreferences(saved)}
          showAllHref={clearHref}
          defaultsHref={clearFiltersHref(path, values.sort)}
        />
      )}
      {rangeError && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          {rangeError}
        </p>
      )}
      {(isSearch || applyDefaults) &&
        !rangeError &&
        hasFilters(activeFilters) && (
          <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {/* Also for visitors: the page asks them to sign in and keeps the search (US-16.F1). */}
            <Link
              href={saveSearchHref(activeFilters)}
              className={secondaryActionClass}
            >
              Save this search
            </Link>
            {session && (
              <Link
                href={SAVED_SEARCHES_PATH}
                className="font-medium text-emerald-700 underline-offset-4 hover:underline"
              >
                My saved searches
              </Link>
            )}
          </div>
        )}
      {/* Focused after a search, so keyboard and screen reader users land on the results. */}
      <h2 id={RESULTS_HEADING_ID} tabIndex={-1} className="sr-only">
        Search results
      </h2>
      <PropertyList
        filters={activeFilters}
        clearHref={clearHref}
        sortControl={<SortSelect values={values} />}
      />
    </section>
  );
}
