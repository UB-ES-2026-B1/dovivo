import { type Metadata } from "next";

import { readResetToken } from "~/app/_lib/password-recovery";
import { InvalidLinkNotice } from "~/app/reset-password/invalid-link-notice";
import { ResetPasswordForm } from "~/app/reset-password/reset-password-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  // The URL carries the reset token: never send it to other sites in the Referer header.
  // Not "no-referrer": then the browser sends `Origin: null` with the form and Next rejects the
  // server action when JavaScript is off.
  referrer: "same-origin",
  robots: { index: false },
};

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * US-08.F2: the page the reset email links to (`/reset-password?token=...`). Public: the token is
 * the proof. Whether it is still valid is only known when the form is sent.
 */
export default async function ResetPasswordPage({ searchParams }: Props) {
  const token = readResetToken((await searchParams).token);

  return (
    <main className="container mx-auto max-w-md px-4 py-10">
      <h1 className="text-3xl font-bold">Choose a new password</h1>
      {token ? <ResetPasswordForm token={token} /> : <InvalidLinkNotice />}
    </main>
  );
}
