import { type Metadata } from "next";
import Link from "next/link";

import { ForgotPasswordForm } from "~/app/forgot-password/forgot-password-form";

export const metadata: Metadata = { title: "Forgot your password?" };

/** US-08.F1: request a link to choose a new password. Public: no session needed. */
export default function ForgotPasswordPage() {
  return (
    <main className="container mx-auto max-w-md px-4 py-10">
      <h1 className="text-3xl font-bold">Forgot your password?</h1>
      <p className="mt-2 text-sm text-slate-600">
        Enter the email you signed up with and we&apos;ll send you a link to
        choose a new one.
      </p>
      <ForgotPasswordForm />
      <p className="mt-6 text-sm text-slate-600">
        Remembered it?{" "}
        <Link
          href="/login"
          className="font-medium text-emerald-700 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </main>
  );
}
