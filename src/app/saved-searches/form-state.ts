import {
  type SavedSearchFormErrors,
  type SavedSearchFormValues,
} from "~/app/_lib/saved-searches";

// Not in `actions.ts`: a "use server" file can only export async functions.

export type SaveSearchState = {
  /** As the user left them, to show the form again after an error. */
  name: string;
  alertsEnabled: boolean;
  saved?: boolean;
  nameErrors?: string[];
  formError?: string;
  /** The account has reached the limit: show the way to the list, to delete one. */
  limitReached?: boolean;
};

export type EditSavedSearchState = {
  values: SavedSearchFormValues;
  fieldErrors?: SavedSearchFormErrors;
  formError?: string;
};

export type AlertsState = { message?: string; error?: string };
export const initialAlertsState: AlertsState = {};

export type DeleteSavedSearchState = { error?: string };
export const initialDeleteSavedSearchState: DeleteSavedSearchState = {};
