import { type Metadata } from "next";

import { contactPrefill } from "~/app/_lib/team-contact";
import { ContactTeamForm } from "~/app/contact/contact-team-form";
import { auth } from "~/server/auth";

export const metadata: Metadata = { title: "Contact us" };

/**
 * US-25.F1: write to the dovivo team about a problem or a general question. Public: a visitor can
 * use it too. Signed in, the name and email come already filled in from the account.
 */
export default async function ContactPage() {
  const session = await auth();

  return (
    <main className="container mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-bold">Contact us</h1>
      <p className="mt-2 text-sm text-slate-600">
        Found a problem or have a question about dovivo? Write to us and the
        team will answer you by email.
      </p>
      <ContactTeamForm prefill={contactPrefill(session?.user)} />
    </main>
  );
}
