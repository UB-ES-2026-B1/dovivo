import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { secondaryActionClass } from "~/app/_lib/action-styles";
import { DeleteAccountButton } from "~/app/profile/delete-account-button";
import { ProfileDetails } from "~/app/profile/profile-details";
import { auth } from "~/server/auth";
import { api, HydrateClient } from "~/trpc/server";

export const metadata: Metadata = { title: "My profile" };

/**
 * The signed-in user's profile (US-04.F1). Private: without a session it redirects to the login
 * and comes back here afterwards. The data comes from `user.me`, which only ever returns the
 * user in the session, so there is no id in the URL.
 */
export default async function ProfilePage() {
  const session = await auth();
  if (!session) redirect("/login?callbackUrl=/profile");

  // Awaited so the server renders the page with the data (not "Loading…") and hands it to the
  // client cache, where profile editing (US-05) can update it with `utils.user.me.setData`.
  await api.user.me.prefetch();

  return (
    <HydrateClient>
      <main className="container mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-3xl font-bold">My profile</h1>
        <ProfileDetails />
        <section className="mt-10 border-t border-slate-200 pt-6">
          <h2 className="text-lg font-semibold">Search preferences</h2>
          <p className="mt-1 text-sm text-slate-600">
            Choose the homes you&apos;re interested in and we&apos;ll show them
            to you by default.
          </p>
          <Link href="/preferences" className={`mt-4 ${secondaryActionClass}`}>
            Manage preferences
          </Link>
        </section>
        <section className="mt-10 border-t border-slate-200 pt-6">
          <h2 className="text-lg font-semibold">Saved searches</h2>
          <p className="mt-1 text-sm text-slate-600">
            Open your searches again and choose which ones send you email
            alerts.
          </p>
          <Link
            href="/saved-searches"
            className={`mt-4 ${secondaryActionClass}`}
          >
            Manage saved searches
          </Link>
        </section>
        {/* US-07.F1. Opens a confirmation first: nothing is deleted from here. */}
        <section
          aria-labelledby="delete-account-heading"
          className="mt-12 rounded-lg border border-red-200 bg-white p-4"
        >
          <h2 id="delete-account-heading" className="text-lg font-semibold">
            Delete account
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Deletes your account and everything in it: your listings, favourites
            and chats. It can&apos;t be undone.
          </p>
          <div className="mt-4">
            <DeleteAccountButton accountId={session.user.id} />
          </div>
        </section>
      </main>
    </HydrateClient>
  );
}
