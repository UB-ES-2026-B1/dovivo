import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { secondaryActionClass } from "~/app/_lib/action-styles";
import { describeFilters } from "~/app/_lib/preferences";
import {
  deleteSavedSearchHref,
  editSavedSearchHref,
  loginUrl,
  nextPageHref,
  openSearchHref,
  readPageCursor,
  SAVED_SEARCHES_PATH,
  savedSearchesNotice,
} from "~/app/_lib/saved-searches";
import { AlertsForm } from "~/app/saved-searches/alerts-form";
import { auth } from "~/server/auth";
import { api } from "~/trpc/server";
import { type RouterOutputs } from "~/trpc/react";

export const metadata: Metadata = { title: "Saved searches" };

type SavedSearch = RouterOutputs["savedSearch"]["list"]["items"][number];
type Props = {
  searchParams: Promise<{
    after?: string | string[];
    done?: string | string[];
  }>;
};

const PAGE_SIZE = 10;

/**
 * "Saved searches" (US-16.F2): the signed-in user's searches, newest first, to open them again,
 * edit or delete them and turn their email alerts on or off. Private: the alert emails link here,
 * so without a session it goes to the login and comes back. No `loading.tsx`, as in "My listings".
 */
export default async function SavedSearchesPage({ searchParams }: Props) {
  const { after, done } = await searchParams;
  const cursor = readPageCursor(after);
  const session = await auth();
  if (!session) {
    redirect(loginUrl(cursor ? nextPageHref(cursor) : SAVED_SEARCHES_PATH));
  }

  const { items, nextCursor } = await api.savedSearch.list({
    limit: PAGE_SIZE,
    cursor,
  });
  // The searches of this page were deleted in the meantime: start again.
  if (cursor && items.length === 0) redirect(SAVED_SEARCHES_PATH);
  const notice = savedSearchesNotice(done);

  return (
    <main className="container mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-bold">Saved searches</h1>

      {notice && (
        <p
          role="status"
          className="mt-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {notice}
        </p>
      )}

      {items.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
          <p>You haven&apos;t saved any searches yet.</p>
          <p className="mt-2">
            Search for homes and press &quot;Save this search&quot;.{" "}
            <Link
              href="/"
              className="font-medium text-emerald-700 underline-offset-4 hover:underline"
            >
              Search homes
            </Link>
          </p>
        </div>
      ) : (
        <ul className="mt-8 space-y-4">
          {items.map((search) => (
            <li key={search.id}>
              <SavedSearchRow search={search} />
            </li>
          ))}
        </ul>
      )}

      {(cursor ?? nextCursor) && (
        <nav aria-label="Pages" className="mt-8 flex justify-between gap-4">
          {cursor ? (
            <Link href={SAVED_SEARCHES_PATH} className={secondaryActionClass}>
              Back to the newest
            </Link>
          ) : (
            <span />
          )}
          {nextCursor && (
            <Link
              href={nextPageHref(nextCursor)}
              className={secondaryActionClass}
            >
              Older searches
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}

function SavedSearchRow({ search }: { search: SavedSearch }) {
  const { id, name, filters, alertsEnabled } = search;
  const status = !filters
    ? { label: "Needs fixing", className: "bg-amber-100 text-amber-900" }
    : alertsEnabled
      ? { label: "Alerts on", className: "bg-emerald-100 text-emerald-800" }
      : { label: "Alerts off", className: "bg-slate-200 text-slate-700" };

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p>
        <span
          className={`inline-block rounded-full px-3 py-0.5 text-xs font-semibold ${status.className}`}
        >
          <span className="sr-only">Status: </span>
          {status.label}
        </span>
      </p>
      <h2 className="mt-1 text-lg font-semibold break-words">{name}</h2>
      <p className="mt-1 text-sm break-words text-slate-600">
        {filters
          ? describeFilters(filters).join(" · ") || "All homes"
          : "The filters of this search are no longer valid. Edit it to choose them again, or delete it."}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {filters && (
          <Link
            href={openSearchHref(filters)}
            aria-label={`See homes for "${name}"`}
            className="inline-flex items-center justify-center rounded-full bg-emerald-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
          >
            See homes
          </Link>
        )}
        <Link
          href={editSavedSearchHref(id)}
          aria-label={`Edit "${name}"`}
          className={secondaryActionClass}
        >
          Edit
        </Link>
        <Link
          href={deleteSavedSearchHref(id)}
          aria-label={`Delete "${name}"`}
          className={`${secondaryActionClass} hover:border-red-700 hover:text-red-700`}
        >
          Delete
        </Link>
      </div>
      {filters && (
        <AlertsForm id={id} name={name} alertsEnabled={alertsEnabled} />
      )}
    </article>
  );
}
