"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";

import { PreferenceFields } from "~/app/_components/preference-fields";
import { type PreferenceFormValues } from "~/app/_lib/preferences";
import { savePreferences } from "~/app/preferences/actions";

/**
 * Search preferences form (US-15). The server action saves the whole form and answers with the
 * values as saved, or as typed with one message per field. Works without JavaScript too.
 */
export function PreferencesForm({
  initialValues,
  provinces,
  canClear,
}: {
  initialValues: PreferenceFormValues;
  provinces: string[];
  /** Whether there is something saved to clear. */
  canClear: boolean;
}) {
  const [state, formAction, isPending] = useActionState(savePreferences, {
    values: initialValues,
  });
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // The button is disabled while saving and loses the focus: move it to the first wrong field, or
  // to the confirmation.
  useEffect(() => {
    if (state.fieldErrors) {
      formRef.current
        ?.querySelector<HTMLElement>("[aria-invalid='true']")
        ?.focus();
    } else if (state.message) {
      messageRef.current?.focus();
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} noValidate className="mt-8">
      {state.message && !isPending && (
        <div
          ref={messageRef}
          role="status"
          tabIndex={-1}
          className="mb-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 focus:outline-none"
        >
          {state.message}{" "}
          <Link href="/" className="font-medium underline underline-offset-4">
            See homes
          </Link>
        </div>
      )}

      <fieldset disabled={isPending} className="min-w-0">
        {/* `key` remounts the fields with the returned values: React resets a form after its action. */}
        <PreferenceFields
          key={JSON.stringify(state.values)}
          values={state.values}
          errors={state.fieldErrors}
          provinces={provinces}
        />
      </fieldset>

      {state.formError && (
        <p
          role="alert"
          className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.formError}
        </p>
      )}
      {state.fieldErrors && (
        <p role="alert" className="mt-6 text-sm text-red-600">
          Some fields need fixing. Check the messages above.
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-emerald-700 px-6 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {isPending ? "Saving…" : "Save preferences"}
        </button>
        {canClear && (
          <button
            type="submit"
            name="intent"
            value="clear"
            disabled={isPending}
            className="rounded-full border border-slate-300 bg-white px-6 py-2 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            Clear preferences
          </button>
        )}
      </div>
    </form>
  );
}
