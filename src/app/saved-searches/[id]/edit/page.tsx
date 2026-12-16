import { type Metadata } from "next";
import { redirect } from "next/navigation";

import { loadProvinces } from "~/app/_lib/load-provinces";
import {
  editSavedSearchHref,
  loginUrl,
  toSavedSearchFormValues,
} from "~/app/_lib/saved-searches";
import { EditSavedSearchForm } from "~/app/saved-searches/[id]/edit/edit-saved-search-form";
import { getOwnSavedSearch } from "~/app/saved-searches/own-saved-search";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Edit saved search" };

type Props = { params: Promise<{ id: string }> };

/** Edit a saved search (US-16.F2), also to repair one whose filters are no longer valid. */
export default async function EditSavedSearchPage({ params }: Props) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect(loginUrl(editSavedSearchHref(id)));

  const [search, provinces] = await Promise.all([
    getOwnSavedSearch(id),
    loadProvinces(),
  ]);

  return (
    <main className="container mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-bold">Edit saved search</h1>
      {!search.filters && (
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The filters of this search are no longer valid. Choose them again.
        </p>
      )}
      <EditSavedSearchForm
        id={search.id}
        initialValues={toSavedSearchFormValues(search)}
        provinces={provinces}
      />
    </main>
  );
}
