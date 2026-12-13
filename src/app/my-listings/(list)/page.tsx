import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { secondaryActionClass } from "~/app/_lib/action-styles";
import { cardLocation } from "~/app/_lib/listing-text";
import {
  editListingHref,
  MY_LISTINGS_PATH,
  myListingDates,
  myListingsNotice,
  myListingStatusLabel,
  myListingStatusTone,
} from "~/app/_lib/my-listings";
import { DeleteListingButton } from "~/app/my-listings/delete-listing-button";
import { ListingStatusForm } from "~/app/my-listings/listing-status-form";
import { formatPrice } from "~/lib/format";
import { auth } from "~/server/auth";
import { api } from "~/trpc/server";
import { type RouterOutputs } from "~/trpc/react";

export const metadata: Metadata = { title: "My listings" };

type MyListing = RouterOutputs["property"]["mine"][number];
type Props = { searchParams: Promise<{ done?: string | string[] }> };

const TONE_CLASS = {
  draft: "bg-amber-100 text-amber-900",
  live: "bg-emerald-100 text-emerald-800",
  inactive: "bg-slate-200 text-slate-700",
} as const;

/**
 * "My listings" (US-19.F1): every listing of the signed-in user, drafts included, last edited
 * first, with its status and the actions to view, edit and delete it, and to mark it as reserved,
 * sold or rented (US-20.F1). Private: without a session it goes to the login and comes back here.
 * After an edit or a delete, `?done=` says it worked; a status change says so under its buttons.
 * No `loading.tsx`: its `<Suspense>` left the status buttons stuck on "Saving…" (the action's
 * re-render never committed) and kept this page on the skeleton without JavaScript.
 */
export default async function MyListingsPage({ searchParams }: Props) {
  const session = await auth();
  if (!session) {
    redirect(`/login?callbackUrl=${encodeURIComponent(MY_LISTINGS_PATH)}`);
  }

  const [listings, { done }] = await Promise.all([
    api.property.mine(),
    searchParams,
  ]);
  const notice = myListingsNotice(done);

  return (
    <main className="container mx-auto max-w-4xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">My listings</h1>
          {listings.length > 0 && (
            <p className="mt-1 text-slate-600">
              {listings.length === 1
                ? "1 listing"
                : `${listings.length} listings`}
            </p>
          )}
        </div>
        <Link
          href="/publish"
          className="rounded-full bg-emerald-700 px-5 py-2 font-medium text-white hover:bg-emerald-800"
        >
          Publish a property
        </Link>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {notice}
        </p>
      )}

      {listings.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
          <p>You haven&apos;t published any homes yet.</p>
          <p className="mt-2">
            <Link
              href="/publish"
              className="font-medium text-emerald-700 underline-offset-4 hover:underline"
            >
              Publish your first listing
            </Link>
          </p>
        </div>
      ) : (
        <ul className="mt-8 space-y-4">
          {listings.map((listing) => (
            <li key={listing.id}>
              <MyListingRow listing={listing} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function MyListingRow({ listing }: { listing: MyListing }) {
  const { cover } = listing;
  const status = myListingStatusLabel(listing.status, listing.listingType);
  const tone = myListingStatusTone(listing.status);

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row">
      <div className="aspect-[3/2] shrink-0 overflow-hidden rounded-lg bg-slate-100 sm:w-44">
        {cover ? (
          // TODO(frontend): switch to next/image once an image host is configured
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover.thumbnailUrl ?? cover.url}
            // The title next to it names the listing, so the photo is decorative here.
            alt=""
            width={cover.width ?? undefined}
            height={cover.height ?? undefined}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">
            No photo yet
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p>
          <span
            className={`inline-block rounded-full px-3 py-0.5 text-xs font-semibold ${TONE_CLASS[tone]}`}
          >
            <span className="sr-only">Status: </span>
            {status}
          </span>
        </p>
        <h2 className="truncate text-lg font-semibold">
          <Link
            href={`/properties/${listing.id}`}
            className="hover:text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:outline-none"
          >
            {listing.title}
          </Link>
        </h2>
        <p className="font-bold text-slate-900">
          {formatPrice(listing.priceCents, {
            currency: listing.currency,
            listingType: listing.listingType,
          })}
        </p>
        <p className="truncate text-sm text-slate-500">
          {cardLocation(listing)}
        </p>
        <p className="text-xs text-slate-500">{myListingDates(listing)}</p>

        <div className="mt-3 flex flex-wrap gap-2">
          {listing.status === "DRAFT" && (
            <Link
              href={`/publish/${listing.id}/photos`}
              className="inline-flex items-center justify-center rounded-full bg-emerald-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Finish and publish
            </Link>
          )}
          <Link
            href={editListingHref(listing.id)}
            aria-label={`Edit "${listing.title}"`}
            className={secondaryActionClass}
          >
            Edit
          </Link>
          <DeleteListingButton propertyId={listing.id} title={listing.title} />
        </div>
        <ListingStatusForm
          propertyId={listing.id}
          title={listing.title}
          status={listing.status}
          listingType={listing.listingType}
        />
      </div>
    </article>
  );
}
