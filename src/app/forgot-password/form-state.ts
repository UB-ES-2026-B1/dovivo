import { type ForgotPasswordErrors } from "~/app/_lib/password-recovery";

// Not in `actions.ts`: a "use server" file can only export async functions.

export type ForgotPasswordState = {
  /** What the user typed, to show it again after an error. */
  email: string;
  fieldErrors?: ForgotPasswordErrors;
  formError?: string;
  /**
   * Set once the request went through. The same confirmation is shown for every address (the API
   * never says whether an account exists), so this is only the address as the user typed it.
   */
  sentTo?: string;
};

export const initialForgotPasswordState: ForgotPasswordState = { email: "" };
