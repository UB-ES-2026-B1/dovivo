import {
  type PreferenceFormErrors,
  type PreferenceFormValues,
} from "~/app/_lib/preferences";

// Not in `actions.ts`: a "use server" file can only export async functions.

export type PreferencesFormState = {
  /** The form as saved or, after an error, as the user left it. */
  values: PreferenceFormValues;
  /** Confirmation shown after saving or clearing. */
  message?: string;
  fieldErrors?: PreferenceFormErrors;
  formError?: string;
};
