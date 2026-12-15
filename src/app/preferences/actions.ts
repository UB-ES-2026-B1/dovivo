"use server";

import { TRPCError } from "@trpc/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

import {
  readPreferenceForm,
  toPreferenceFormErrors,
  toPreferenceFormValues,
} from "~/app/_lib/preferences";
import { type PreferencesFormState } from "~/app/preferences/form-state";
import { api } from "~/trpc/server";

const LOGIN_URL = "/login?callbackUrl=/preferences";
const GENERIC_ERROR = "Something went wrong. Please try again.";

/**
 * Saves the search preferences (US-15), or removes them all with the "Clear preferences" button
 * (`intent=clear`). `preference.set` replaces the whole configuration, so the form sends every
 * field. As a form action it also works without JavaScript.
 */
export async function savePreferences(
  _previous: PreferencesFormState,
  form: FormData,
): Promise<PreferencesFormState> {
  const isClear = form.get("intent") === "clear";
  const { values, input, fieldErrors } = readPreferenceForm(
    isClear ? new FormData() : form,
  );
  if (!input) return { values, fieldErrors };

  let saved;
  try {
    saved = await api.preference.set(input);
  } catch (error) {
    if (error instanceof TRPCError) {
      if (error.code === "UNAUTHORIZED") redirect(LOGIN_URL);
      // The form already uses the server's schema, so this only happens if they drift apart.
      if (error.code === "BAD_REQUEST" && error.cause instanceof ZodError) {
        return {
          values,
          fieldErrors: toPreferenceFormErrors(
            error.cause.flatten().fieldErrors,
          ),
        };
      }
    }
    console.error("preference.set failed", error);
    return { values, formError: GENERIC_ERROR };
  }

  // The listing pages already visited were rendered with the old preferences.
  revalidatePath("/", "layout");
  return {
    values: toPreferenceFormValues(saved),
    message: isClear ? "Preferences cleared." : "Preferences saved.",
  };
}
