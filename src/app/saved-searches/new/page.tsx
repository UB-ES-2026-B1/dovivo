import { type Metadata } from "next";
import { redirect } from "next/navigation";

import { describeFilters } from "~/app/_lib/preferences";
import {
  hasFilters,
  loginUrl,
  openSearchHref,
  readSearchToSave,
  SAVED_SEARCHES_PATH,
  saveSearchHref,
  searchRangeError,
  searchToSaveQuery,
  suggestedName,
} from "~/app/_lib/saved-searches";
import { type RawSearchParams } from "~/app/_lib/search-filters";
import { SaveSearchForm } from "~/app/saved-searches/new/save-search-form";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Save this search" };

type Props = { searchParams: Promise<RawSearchParams> };

/**
 * "Save this search" (US-16.F1), opened from the listing with its filters in the URL. A visitor
 * signs in first and comes back here with the same search.
 */
export default async function SaveSearchPage({ searchParams }: Props) {
  const filters = readSearchToSave(await searchParams);
  if (!hasFilters(filters)) redirect(SAVED_SEARCHES_PATH);
  if (searchRangeError(filters)) redirect(openSearchHref(filters));

  const session = await auth();
  if (!session) redirect(loginUrl(saveSearchHref(filters)));

  const description = describeFilters(filters);

  return (
    <main className="container mx-auto max-w-xl px-4 py-10">
      <h1 className="text-3xl font-bold">Save this search</h1>
      <p className="mt-4 rounded-xl bg-slate-100 px-4 py-3 text-sm font-medium break-words text-slate-900">
        <span className="sr-only">Filters: </span>
        {description.join(" · ")}
      </p>
      <SaveSearchForm
        // Another search is another form: no name or confirmation left over from the last one.
        key={searchToSaveQuery(filters)}
        search={searchToSaveQuery(filters)}
        defaultName={suggestedName(description)}
        resultsHref={openSearchHref(filters)}
      />
    </main>
  );
}
