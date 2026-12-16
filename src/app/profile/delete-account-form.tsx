"use client";

import { useActionState, useEffect, useId } from "react";

import { CONFIRM_FIELD, DELETED_DATA } from "~/app/_lib/delete-account";
import { deleteAccount } from "~/app/profile/delete-account-actions";
import {
  initialDeleteAccountState,
  type DeleteAccountState,
} from "~/app/profile/delete-account-state";

type Done = NonNullable<DeleteAccountState["done"]>;

/**
 * The confirmed delete (US-07.F1): a box to tick ("I understand…") and the red button, which posts
 * to `deleteAccount`. Used inside the dialog and on the confirmation page, so it also works without
 * JavaScript. `cancel` is the way out next to the button (closes the dialog, or a link back).
 */
export function DeleteAccountForm({
  accountId,
  cancel,
  onDone,
  onBusyChange,
}: {
  accountId: string;
  cancel: React.ReactNode;
  /** When set (the dialog), the action doesn't sign out or redirect: this runs instead. */
  onDone?: (done: Done) => void;
  /** Tells the dialog when a delete is running, so Escape can't close it halfway. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const [state, formAction, isPending] = useActionState(
    deleteAccount,
    initialDeleteAccountState,
  );
  const checkboxId = useId();
  const confirmErrorId = useId();
  // After a successful delete the page is about to reload: keep the button disabled until then.
  const busy = isPending || !!state.done;

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (state.done) onDone?.(state.done);
  }, [state.done, onDone]);

  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="expectedAccountId" value={accountId} />
      {onDone && <input type="hidden" name="navigate" value="client" />}
      <div className="flex items-start gap-3">
        <input
          id={checkboxId}
          name={CONFIRM_FIELD}
          type="checkbox"
          // After a server error the user already confirmed: keep it ticked so "try again" is one
          // click. React resets the form after each action (and, without JavaScript, the page is
          // rendered again), and both go back to this default.
          defaultChecked={!!state.error}
          aria-invalid={!!state.confirmError}
          aria-describedby={state.confirmError ? confirmErrorId : undefined}
          className="mt-1 size-4 shrink-0 accent-red-700"
        />
        <label htmlFor={checkboxId} className="text-sm text-slate-800">
          I understand that my account and all its data will be deleted for
          good.
        </label>
      </div>
      {state.confirmError && (
        <p
          id={confirmErrorId}
          role="alert"
          className="mt-2 text-sm text-red-600"
        >
          {state.confirmError}
        </p>
      )}
      {state.error && (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.error}
        </p>
      )}
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {cancel}
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-red-700 px-5 py-2 font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
        >
          {busy ? "Deleting…" : "Delete my account"}
        </button>
      </div>
    </form>
  );
}

/** What deleting the account means, said the same way in the dialog and on the confirmation page. */
export function DeleteAccountWarning() {
  return (
    <div className="text-slate-600">
      <p>
        This can&apos;t be undone. Once your account is deleted you will lose:
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {DELETED_DATA.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
