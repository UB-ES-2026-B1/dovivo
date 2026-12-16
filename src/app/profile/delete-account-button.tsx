"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useId, useRef, useState } from "react";

import {
  ACCOUNT_DELETED_URL,
  DELETE_ACCOUNT_PATH,
} from "~/app/_lib/delete-account";
import { hasLostSession } from "~/app/_lib/session-lost";
import {
  DeleteAccountForm,
  DeleteAccountWarning,
} from "~/app/profile/delete-account-form";
import { type DeleteAccountState } from "~/app/profile/delete-account-state";

/**
 * "Delete my account" with a confirmation first (US-07.F1). It is a link to the confirmation page,
 * so it works before JavaScript loads; with JavaScript it opens the same confirmation in a modal
 * `<dialog>` instead (focus trapped, Escape or Cancel closes it, focus goes back to the link).
 */
export function DeleteAccountButton({ accountId }: { accountId: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const busyRef = useRef(false);
  const headingId = useId();
  // Changes on every open: the form below remounts, unticked and without the last error.
  const [openCount, setOpenCount] = useState(0);
  const queryClient = useQueryClient();

  const onBusyChange = useCallback((busy: boolean) => {
    busyRef.current = busy;
  }, []);

  const onDone = useCallback(
    async (done: NonNullable<DeleteAccountState["done"]>) => {
      // Drop the private data cached in this tab (profile, favourites, chats…).
      queryClient.clear();
      // Auth.js rejects the session of a deleted account and, on this request, deletes its
      // cookie. Errors are ignored: the reload below asks the server again anyway.
      await hasLostSession();
      // A full page load, not a client navigation: nothing from the signed-in pages stays in
      // memory, and Back can't show them from the router cache.
      window.location.replace(done === "deleted" ? ACCOUNT_DELETED_URL : "/");
    },
    [queryClient],
  );

  function open(event: React.MouseEvent<HTMLAnchorElement>) {
    // Let Ctrl/Cmd-click open the page in a new tab, as with any link.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    setOpenCount((count) => count + 1);
    dialogRef.current?.showModal();
  }

  function close() {
    if (!busyRef.current) dialogRef.current?.close();
  }

  return (
    <>
      <a
        href={DELETE_ACCOUNT_PATH}
        onClick={open}
        className="inline-flex items-center justify-center rounded-full border border-red-300 bg-white px-4 py-2 font-medium text-red-700 hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:outline-none"
      >
        Delete my account
      </a>
      <dialog
        ref={dialogRef}
        aria-labelledby={headingId}
        // Escape: not while the delete is running, so the result is never lost.
        onCancel={(event) => {
          if (busyRef.current) event.preventDefault();
        }}
        className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md rounded-xl p-6 shadow-xl backdrop:bg-slate-900/50"
      >
        <h2 id={headingId} className="text-xl font-semibold">
          Delete your account?
        </h2>
        <div className="mt-3">
          <DeleteAccountWarning />
        </div>
        <div className="mt-6">
          <DeleteAccountForm
            key={`${accountId}:${openCount}`}
            accountId={accountId}
            onDone={onDone}
            onBusyChange={onBusyChange}
            cancel={
              <button
                type="button"
                // The first focusable control: Enter right after opening cancels, not deletes.
                autoFocus
                onClick={close}
                className="rounded-full border border-slate-300 px-5 py-2 font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:outline-none"
              >
                Cancel
              </button>
            }
          />
        </div>
      </dialog>
    </>
  );
}
