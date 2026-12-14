"use server";

import { redirect } from "next/navigation";

import {
  describeResetFailure,
  readResetPasswordForm,
  SIGN_IN_AFTER_RESET_URL,
} from "~/app/_lib/password-recovery";
import { type ResetPasswordState } from "~/app/reset-password/form-state";
import { auth, signOut } from "~/server/auth";
import { api } from "~/trpc/server";

/**
 * "Choose a new password" (US-08): sends the token from the emailed link and the new password to
 * the API, then opens the sign-in page. As a form action it also works without JavaScript.
 */
export async function resetPassword(
  _previous: ResetPasswordState,
  form: FormData,
): Promise<ResetPasswordState> {
  const { input, fieldErrors, invalidLink } = readResetPasswordForm(form);
  if (invalidLink) return { invalidLink: true };
  if (!input) return { fieldErrors };

  try {
    await api.auth.resetPassword(input);
  } catch (error) {
    const failure = describeResetFailure(error);
    if (failure.kind === "invalidLink") return { invalidLink: true };
    if (failure.kind === "fieldErrors") {
      return { fieldErrors: failure.fieldErrors };
    }
    // Never log the error itself: it may contain the token.
    console.error("auth.resetPassword failed");
    return { formError: failure.message };
  }

  // Outside the try/catch: both work by throwing a redirect.
  // A session open in this browser was started with the old password, and /login would skip the
  // "password changed" notice for a signed-in user, so close it first. Sessions on other devices
  // are the backend's job (JWT).
  if (await auth()) {
    await signOut({ redirectTo: SIGN_IN_AFTER_RESET_URL });
  }
  redirect(SIGN_IN_AFTER_RESET_URL);
}
