import Link from "next/link";

import { PublicListings } from "~/app/_components/public-listings";
import { isAccountDeletedNotice } from "~/app/_lib/delete-account";
import { type RawSearchParams } from "~/app/_lib/search-filters";
import { auth } from "~/server/auth";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<RawSearchParams> };

/**
 * Home page: short intro and the public listing of homes for sale and rent (US-09), with the
 * search filters (US-10).
 */
export default async function Home({ searchParams }: Props) {
  // `account` is only the notice below, not a filter: kept out of the listing, which would
  // otherwise redirect to the clean URL without it.
  const { account, ...listingParams } = await searchParams;

  return (
    <main className="container mx-auto px-4 py-10">
      {/* Right after deleting the account (US-07.F1), now as a visitor. */}
      {isAccountDeletedNotice({ account }) && !(await auth()) && (
        <p
          role="status"
          className="mb-8 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          Your account has been deleted. Thanks for using dovivo.
        </p>
      )}
      <section className="mb-10 text-center">
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
          Find where you <span className="text-emerald-700">live</span>.
        </h1>
        <p className="mt-4 text-lg text-slate-600">
          Buy, rent or{" "}
          <Link
            href="/publish"
            className="font-medium text-emerald-700 underline-offset-4 hover:underline"
          >
            publish
          </Link>{" "}
          homes with dovivo.
        </p>
      </section>
      <h2 className="mb-4 text-2xl font-bold">Latest homes</h2>
      <PublicListings
        listingType={undefined}
        path="/"
        searchParams={listingParams}
      />
    </main>
  );
}
