import {
  type ContactFieldErrors,
  type ContactValues,
} from "~/app/_lib/team-contact";

// Not in `actions.ts`: a "use server" file can only export async functions.

export type ContactFormState = {
  /** What is in the fields: the prefill at first, then what the user typed. */
  values: ContactValues;
  fieldErrors?: ContactFieldErrors;
  formError?: string;
  /** Set once the message was saved: the form is replaced by a confirmation. */
  sent?: true;
  /**
   * Goes up with every answer of the action. The form uses it as `key`, so the fields show
   * `values` again after React resets the form on submit.
   */
  version: number;
};

export function initialContactState(values: ContactValues): ContactFormState {
  return { values, version: 0 };
}
