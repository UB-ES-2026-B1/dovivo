import { type Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { DELETE_ACCOUNT_PATH, PROFILE_PATH } from "~/app/_lib/delete-account";
import {
  DeleteAccountForm,
  DeleteAccountWarning,
} from "~/app/profile/delete-account-form";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Delete account" };

/**
 * Confirm deleting the account (US-07.F1). "Delete my account" on the profile usually opens this
 * in a dialog; this page is what opens without JavaScript, or in a new tab. Private: without a
 * session it goes to the login and comes back here afterwards.
 */
export default async function DeleteAccountPage() {
  const session = await auth();
  if (!session) {
    redirect(`/login?callbackUrl=${encodeURIComponent(DELETE_ACCOUNT_PATH)}`);
  }

  return (
    <main className="container mx-auto max-w-lg px-4 py-10">
      <h1 className="text-3xl font-bold">Delete your account?</h1>
      <div className="mt-4">
        <DeleteAccountWarning />
      </div>
      <div className="mt-8">
        <DeleteAccountForm
          accountId={session.user.id}
          cancel={
            <Link
              href={PROFILE_PATH}
              className="rounded-full border border-slate-300 px-5 py-2 text-center font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Link>
          }
        />
      </div>
    </main>
  );
}
