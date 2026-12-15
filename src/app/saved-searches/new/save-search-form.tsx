"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";

import { Field } from "~/app/_components/form-field";
import {
  NAME_MAX_LENGTH,
  SAVED_SEARCHES_PATH,
} from "~/app/_lib/saved-searches";
import { saveSearch } from "~/app/saved-searches/actions";

const linkClass = "font-medium underline underline-offset-4";

/** Name and alerts of the search to save (US-16.F1), replaced by a confirmation once saved. */
export function SaveSearchForm({
  search,
  defaultName,
  resultsHref,
}: {
  /** The filters, as a query string. */
  search: string;
  defaultName: string;
  /** The listing with this search, to go back to it. */
  resultsHref: string;
}) {
  const [state, formAction, isPending] = useActionState(saveSearch, {
    name: defaultName,
    alertsEnabled: true,
  });
  const formRef = useRef<HTMLFormElement>(null);
  const savedRef = useRef<HTMLDivElement>(null);

  // The button is disabled while saving and loses the focus: move it to the result.
  useEffect(() => {
    if (state.saved) savedRef.current?.focus();
    else if (state.nameErrors) {
      formRef.current
        ?.querySelector<HTMLElement>("[aria-invalid='true']")
        ?.focus();
    }
  }, [state]);

  if (state.saved) {
    return (
      <div
        ref={savedRef}
        role="status"
        tabIndex={-1}
        className="mt-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 focus:outline-none"
      >
        <p className="break-words">
          &quot;{state.name}&quot; is saved.{" "}
          {state.alertsEnabled
            ? "We'll email you when new homes match it."
            : "Its alerts are off."}
        </p>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <Link href={resultsHref} className={linkClass}>
            Back to the results
          </Link>
          <Link href={SAVED_SEARCHES_PATH} className={linkClass}>
            My saved searches
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form ref={formRef} action={formAction} noValidate className="mt-6">
      <input type="hidden" name="search" value={search} />
      {/* Disabled while saving, so a second click can't save it twice. */}
      <fieldset disabled={isPending} className="min-w-0">
        {/* `key` remounts the fields with the returned values: React resets a form after its action. */}
        <div
          key={JSON.stringify([state.name, state.alertsEnabled])}
          className="space-y-4"
        >
          <Field
            label="Name"
            name="name"
            maxLength={NAME_MAX_LENGTH}
            defaultValue={state.name}
            errors={state.nameErrors}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="alertsEnabled"
              defaultChecked={state.alertsEnabled}
              className="size-4 accent-emerald-700"
            />
            Email me when new homes match this search
          </label>
        </div>
      </fieldset>

      {state.formError && (
        <p
          role="alert"
          className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.formError}{" "}
          {state.limitReached && (
            <Link href={SAVED_SEARCHES_PATH} className={linkClass}>
              Manage saved searches
            </Link>
          )}
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-full bg-emerald-700 px-6 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {isPending ? "Saving…" : "Save search"}
        </button>
        <Link
          href={resultsHref}
          className="rounded-full border border-slate-300 bg-white px-6 py-2 font-medium text-slate-700 hover:bg-slate-100"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
