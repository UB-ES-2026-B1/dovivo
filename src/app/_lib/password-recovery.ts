import { TRPCError } from "@trpc/server";
import { ZodError } from "zod";

import {
  forgotPasswordSchema,
  resetPasswordSchema,
  type ForgotPasswordInput,
  type ResetPasswordInput,
} from "~/lib/validators/auth";

/**
 * Password recovery (US-08): the logic behind the "Forgot your password?" and "Choose a new
 * password" forms, kept out of the server actions so it can be unit tested without Next.
 */

export const FORGOT_PASSWORD_PATH = "/forgot-password";
/** Where a successful reset sends the user, with a notice on the sign-in page. */
export const SIGN_IN_AFTER_RESET_URL = "/login?reset=1";

export const GENERIC_ERROR = "Something went wrong. Please try again.";
export const TOO_MANY_REQUESTS_ERROR =
  "Too many requests. Wait a few minutes and try again.";
export const PASSWORDS_DIFFERENT_ERROR = "The passwords don't match";

export type ForgotPasswordErrors = Partial<Record<"email", string[]>>;
export type ResetPasswordErrors = Partial<
  Record<"password" | "confirmPassword", string[]>
>;

/** A form value as text: a missing field or a file counts as an empty string. */
function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Reads the "Forgot your password?" form. `email` is what the user typed (to show it again);
 * `input` is only set when it is valid for `auth.forgotPassword`.
 */
export function readForgotPasswordForm(form: FormData): {
  email: string;
  input?: ForgotPasswordInput;
  fieldErrors?: ForgotPasswordErrors;
} {
  const email = text(form, "email");
  const parsed = forgotPasswordSchema.safeParse({ email });
  if (!parsed.success) {
    return { email, fieldErrors: parsed.error.flatten().fieldErrors };
  }
  return { email, input: parsed.data };
}

/**
 * Reads the "Choose a new password" form: the token from the hidden field (passed unchanged, as the
 * API asks), the new password and its confirmation. The confirmation is only checked here, the
 * API doesn't know about it.
 */
export function readResetPasswordForm(form: FormData): {
  token: string;
  input?: ResetPasswordInput;
  fieldErrors?: ResetPasswordErrors;
  /** The token can never be valid (empty or too long): no point in asking the API. */
  invalidLink?: true;
} {
  const token = text(form, "token");
  const password = text(form, "password");
  const confirmPassword = text(form, "confirmPassword");

  const parsed = resetPasswordSchema.safeParse({ token, password });
  const errors = parsed.success ? {} : parsed.error.flatten().fieldErrors;
  if (errors.token) return { token, invalidLink: true };

  const fieldErrors: ResetPasswordErrors = {};
  if (errors.password) fieldErrors.password = errors.password;
  if (password !== confirmPassword) {
    fieldErrors.confirmPassword = [PASSWORDS_DIFFERENT_ERROR];
  }

  if (parsed.success && !fieldErrors.confirmPassword) {
    return { token, input: parsed.data };
  }
  return { token, fieldErrors };
}

/**
 * The `token` query parameter of the emailed link (`/reset-password?token=...`), unchanged.
 * `null` when it is missing or empty: there is nothing to send to the API.
 */
export function readResetToken(
  value: string | string[] | undefined,
): string | null {
  const token = Array.isArray(value) ? value[0] : value;
  if (!token) return null;
  return token;
}

/** How a failed `auth.resetPassword` call should be shown. */
export type ResetFailure =
  /** Unknown, used, replaced or expired link: offer to request a new one. */
  | { kind: "invalidLink" }
  | { kind: "fieldErrors"; fieldErrors: ResetPasswordErrors }
  | { kind: "error"; message: string };

export function describeResetFailure(error: unknown): ResetFailure {
  if (error instanceof TRPCError) {
    if (error.code === "BAD_REQUEST") {
      // The form uses the server's schema, so this only happens if they drift apart.
      if (error.cause instanceof ZodError) {
        const { password, token } = error.cause.flatten().fieldErrors;
        // A token the schema rejects (e.g. too long) can never work: same as an expired one.
        if (token && !password) return { kind: "invalidLink" };
        return { kind: "fieldErrors", fieldErrors: { password } };
      }
      return { kind: "invalidLink" };
    }
    if (error.code === "TOO_MANY_REQUESTS") {
      return { kind: "error", message: TOO_MANY_REQUESTS_ERROR };
    }
  }
  return { kind: "error", message: GENERIC_ERROR };
}
