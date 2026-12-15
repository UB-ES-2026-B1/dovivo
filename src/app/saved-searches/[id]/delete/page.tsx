import { type Metadata } from "next";
import { redirect } from "next/navigation";

import { deleteSavedSearchHref, loginUrl } from "~/app/_lib/saved-searches";
import { DeleteSavedSearchForm } from "~/app/saved-searches/[id]/delete/delete-saved-search-form";
import { getOwnSavedSearch } from "~/app/saved-searches/own-saved-search";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Delete saved search" };

type Props = { params: Promise<{ id: string }> };

/** Confirm before deleting a saved search (US-16.F2). */
export default async function DeleteSavedSearchPage({ params }: Props) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect(loginUrl(deleteSavedSearchHref(id)));

  const search = await getOwnSavedSearch(id);

  return (
    <main className="container mx-auto max-w-lg px-4 py-10">
      <h1 className="text-3xl font-bold">Delete this search?</h1>
      <p className="mt-4 text-slate-600">
        <span className="font-medium break-words text-slate-900">
          &quot;{search.name}&quot;
        </span>{" "}
        will be deleted and you won&apos;t get any more alerts for it. This
        can&apos;t be undone.
      </p>
      <DeleteSavedSearchForm id={search.id} />
    </main>
  );
}
