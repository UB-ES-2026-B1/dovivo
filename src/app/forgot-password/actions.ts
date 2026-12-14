"use server";

import { TRPCError } from "@trpc/server";

import {
  GENERIC_ERROR,
  readForgotPasswordForm,
  TOO_MANY_REQUESTS_ERROR,
} from "~/app/_lib/password-recovery";
import { type ForgotPasswordState } from "~/app/forgot-password/form-state";
import { api } from "~/trpc/server";

/**
 * "Forgot your password?" (US-08): asks the API to email a reset link. The API answers the same for
 * every address, so the page always shows the same confirmation. As a form action it also works
 * without JavaScript.
 */
export async function requestResetLink(
  _previous: ForgotPasswordState,
  form: FormData,
): Promise<ForgotPasswordState> {
  const { email, input, fieldErrors } = readForgotPasswordForm(form);
  if (!input) return { email, fieldErrors };

  try {
    await api.auth.forgotPassword(input);
  } catch (error) {
    if (error instanceof TRPCError && error.code === "TOO_MANY_REQUESTS") {
      return { email, formError: TOO_MANY_REQUESTS_ERROR };
    }
    // Never log the error: it may contain the address.
    console.error("auth.forgotPassword failed");
    return { email, formError: GENERIC_ERROR };
  }

  return { email, sentTo: input.email };
}
