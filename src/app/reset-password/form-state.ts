import { type ResetPasswordErrors } from "~/app/_lib/password-recovery";

// Not in `actions.ts`: a "use server" file can only export async functions.

export type ResetPasswordState = {
  fieldErrors?: ResetPasswordErrors;
  formError?: string;
  /** The link is unknown, used, replaced or expired: show "request a new link" instead of the form. */
  invalidLink?: boolean;
};

export const initialResetPasswordState: ResetPasswordState = {};
