import { redirect } from "next/navigation";

import { ListingTypeTabs } from "~/app/_components/listing-type-tabs";
import { type PropertyFeedFilters } from "~/app/_components/property-feed";
import { PropertyList } from "~/app/_components/property-list";
import { SearchFiltersForm } from "~/app/_components/search-filters-form";
import { SortSelect } from "~/app/_components/sort-select";
import {
  parseSearchParams,
  receivedQuery,
  RESULTS_HEADING_ID,
  searchQuery,
  type RawSearchParams,
} from "~/app/_lib/search-filters";

/**
 * Operation selector, search filters, sort selector and grid, shared by the home page, /buy and
 * /rent (US-09, US-10, US-11). The filters and the order come from the URL, so a search can be
 * shared.
 *
 * The list is not wrapped in <Suspense>: a streamed boundary leaves the skeleton on screen when
 * JavaScript is off, because the script that swaps in the cards never runs. The first page takes
 * a few milliseconds, so the page simply waits for it. With JavaScript, a new search or order
 * keeps the current cards on screen while the new ones load ("Searching…" / "Sorting…").
 */
export function PublicListings({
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

  return (
    <section aria-label="Listings">
      <ListingTypeTabs active={listingType} query={query} />
      <SearchFiltersForm values={values} />
      {/* Focused after a search, so keyboard and screen reader users land on the results. */}
      <h2 id={RESULTS_HEADING_ID} tabIndex={-1} className="sr-only">
        Search results
      </h2>
      <PropertyList
        filters={{ listingType, ...filters }}
        sortControl={<SortSelect values={values} />}
      />
    </section>
  );
}
