"use client";

import { useActionState, useEffect, useRef } from "react";

import { Field } from "~/app/_components/form-field";
import { requestResetLink } from "~/app/forgot-password/actions";
import { initialForgotPasswordState } from "~/app/forgot-password/form-state";
import { RESET_LINK_TTL_MINUTES } from "~/lib/validators/auth";

const submitClass =
  "w-full rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60";

/**
 * "Forgot your password?" form (US-08). The server action asks the API for a reset link; then the
 * form is replaced by a confirmation that is the same for every address. Works without JavaScript
 * too (a plain POST to the same action).
 */
export function ForgotPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    requestResetLink,
    initialForgotPasswordState,
  );
  const confirmationRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLDivElement>(null);

  // Move the focus to what changed, so keyboard and screen reader users notice it.
  useEffect(() => {
    if (state.sentTo) confirmationRef.current?.focus();
    else if (state.fieldErrors)
      emailRef.current?.querySelector("input")?.focus();
  }, [state]);

  if (state.sentTo) {
    return (
      <div
        ref={confirmationRef}
        tabIndex={-1}
        role="status"
        className="mt-6 space-y-4 focus:outline-none"
      >
        <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          If there is a dovivo account for{" "}
          <strong className="break-all">{state.sentTo}</strong>, we have sent it
          a link to choose a new password. Check your inbox and your spam
          folder. The link works once and expires in {RESET_LINK_TTL_MINUTES}{" "}
          minutes.
        </p>

        {/* Same action again with the same address: only the newest link works. */}
        <form action={formAction}>
          <input type="hidden" name="email" value={state.sentTo} />
          <button
            type="submit"
            disabled={isPending}
            className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-60"
          >
            {isPending ? "Sending…" : "Didn't get it? Send another link"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <form action={formAction} noValidate className="mt-6 space-y-4">
      <div ref={emailRef}>
        {/* `key` keeps what the user typed after a failed submit (React resets the form). */}
        <Field
          key={state.email}
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.email}
          errors={state.fieldErrors?.email}
        />
      </div>

      {state.formError && (
        <p role="alert" className="text-sm text-red-600">
          {state.formError}
        </p>
      )}

      <button type="submit" disabled={isPending} className={submitClass}>
        {isPending ? "Sending…" : "Send reset link"}
      </button>
    </form>
  );
}
