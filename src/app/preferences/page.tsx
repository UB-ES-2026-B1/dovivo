import { type Metadata } from "next";
import { redirect } from "next/navigation";

import { loadProvinces } from "~/app/_lib/load-provinces";
import { hasPreferences, toPreferenceFormValues } from "~/app/_lib/preferences";
import { PreferencesForm } from "~/app/preferences/preferences-form";
import { auth } from "~/server/auth";
import { api } from "~/trpc/server";

export const metadata: Metadata = { title: "Search preferences" };

/**
 * The signed-in user's search preferences (US-15): the homes they are interested in, shown by
 * default on the listing pages. Private: without a session it redirects to the login.
 */
export default async function PreferencesPage() {
  const session = await auth();
  if (!session) redirect("/login?callbackUrl=/preferences");

  const [saved, provinces] = await Promise.all([
    api.preference.get(),
    loadProvinces(),
  ]);

  return (
    <main className="container mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-bold">Search preferences</h1>
      <p className="mt-2 text-slate-600">
        Tell us what you&apos;re looking for and we&apos;ll show you matching
        homes by default. Leave a field empty if you don&apos;t mind.
      </p>
      <PreferencesForm
        initialValues={toPreferenceFormValues(saved)}
        provinces={provinces}
        canClear={hasPreferences(saved)}
      />
    </main>
  );
}
