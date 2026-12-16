"use server";

import { TRPCError } from "@trpc/server";

import {
  ACCOUNT_DELETED_URL,
  CONFIRM_REQUIRED_ERROR,
  describeDeleteAccountFailure,
  isDeleteConfirmed,
} from "~/app/_lib/delete-account";
import { type DeleteAccountState } from "~/app/profile/delete-account-state";
import { auth, signOut } from "~/server/auth";
import { api } from "~/trpc/server";

/**
 * Deletes the signed-in account once the user has ticked the confirmation (US-07.F1). The id comes
 * from the session in `user.deleteAccount`, never from the form. A form action, so the
 * confirmation page also works without JavaScript.
 *
 * The dialog sends `navigate=client` and finishes on the client: it drops the private data cached
 * in the browser, clears the session cookie and reloads the home page. Signing out (or
 * revalidating) here would make Next re-render /profile in this same response, and that page
 * sends a visitor to the login before the dialog can do its part.
 */
export async function deleteAccount(
  _previous: DeleteAccountState,
  form: FormData,
): Promise<DeleteAccountState> {
  if (!isDeleteConfirmed(form)) return { confirmError: CONFIRM_REQUIRED_ERROR };
  const onClient = form.get("navigate") === "client";

  try {
    const session = await auth();
    if (!session) throw new TRPCError({ code: "UNAUTHORIZED" });
    // Another tab may have switched accounts. The form can veto deletion, never select its target.
    if (form.get("expectedAccountId") !== session.user.id) {
      return {
        confirmError:
          "Your account has changed. Reload your profile and confirm again.",
      };
    }
    await api.user.deleteAccount({ confirm: true });
  } catch (error) {
    const failure = describeDeleteAccountFailure(error);
    if (failure.kind === "retry") {
      console.error("user.deleteAccount failed", error);
      return { error: failure.message };
    }
    // No session: a second submit after the account was already deleted (a double click without
    // JavaScript), or it was blocked or signed out meanwhile. They are a visitor now either way:
    // clear what's left of the session and go home, without the "deleted" notice.
    if (onClient) return { done: "signedOut" };
    await signOut({ redirectTo: "/" });
  }

  if (onClient) return { done: "deleted" };

  // Without JavaScript: clear the session cookie and go home as a visitor. It's a full page load,
  // so nothing private stays cached. Outside the try/catch: it works by throwing a redirect.
  await signOut({ redirectTo: ACCOUNT_DELETED_URL });
  return { done: "deleted" };
}
