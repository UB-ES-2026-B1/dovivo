"use client";

import { useActionState, useEffect, useRef } from "react";

import { Field } from "~/app/_components/form-field";
import { resetPassword } from "~/app/reset-password/actions";
import { initialResetPasswordState } from "~/app/reset-password/form-state";
import { InvalidLinkNotice } from "~/app/reset-password/invalid-link-notice";
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from "~/lib/validators/auth";

/**
 * "Choose a new password" form (US-08). The token from the emailed link travels in a hidden field,
 * unchanged. On success the action opens the sign-in page; if the API says the link is no longer
 * valid, the form is replaced by a "request a new link" notice. Works without JavaScript too.
 */
export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, isPending] = useActionState(
    resetPassword,
    initialResetPasswordState,
  );
  const formRef = useRef<HTMLFormElement>(null);

  // After a failed submit, move the focus to the first wrong field.
  useEffect(() => {
    if (!state.fieldErrors) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [state]);

  if (state.invalidLink) return <InvalidLinkNotice />;

  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      className="mt-6 space-y-4"
    >
      <input type="hidden" name="token" value={token} />
      {/*
        Passwords are never sent back by the action, so after an error both fields are empty again
        (React resets the form). The user retypes them, like on most sites.
      */}
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
        maxLength={PASSWORD_MAX_BYTES}
        errors={state.fieldErrors?.password}
      />
      <Field
        label="Repeat the new password"
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_BYTES}
        errors={state.fieldErrors?.confirmPassword}
      />

      {state.formError && (
        <p role="alert" className="text-sm text-red-600">
          {state.formError}
        </p>
      )}

      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
      >
        {isPending ? "Saving…" : "Save new password"}
      </button>
    </form>
  );
}
