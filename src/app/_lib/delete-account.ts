import { TRPCError } from "@trpc/server";

/**
 * Delete account (US-07.F1): the logic behind the confirmation, kept out of the server action so
 * it can be unit tested without Next.
 */

export const PROFILE_PATH = "/profile";
/** Confirmation page: what "Delete my account" opens without JavaScript, or in a new tab. */
export const DELETE_ACCOUNT_PATH = "/profile/delete";
/** Where a deleted account ends up: the home page, as a visitor, with a notice. */
export const ACCOUNT_DELETED_URL = "/?account=deleted";

/** Name of the checkbox the user has to tick to confirm. */
export const CONFIRM_FIELD = "confirm";

export const CONFIRM_REQUIRED_ERROR =
  "Tick the box to confirm that you want to delete your account.";
export const PHOTOS_ERROR =
  "We couldn't finish deleting your photos, so your account hasn't been deleted. Please try again in a few minutes.";
export const GENERIC_ERROR =
  "Your account couldn't be deleted. Please try again.";

/** What is lost, in the order shown in the confirmation. Matches `user.deleteAccount` (docs/api.md). */
export const DELETED_DATA = [
  "Your profile and your sign-in details.",
  "All your listings, including drafts, and their photos.",
  "Your favourites, saved searches and alerts, and preferences.",
  "Your chats: they also disappear for the people you were talking to.",
] as const;

/** The user ticked the confirmation box. Anything else (missing, a file, another value) is a no. */
export function isDeleteConfirmed(form: FormData): boolean {
  return form.get(CONFIRM_FIELD) === "on";
}

export type DeleteAccountFailure =
  /** No session any more: already deleted (a second submit), blocked or signed out elsewhere. */
  | { kind: "signedOut" }
  /** Nothing was deleted: show the message and let the user try again. */
  | { kind: "retry"; message: string };

/** Turns an error from `user.deleteAccount` into what the confirmation should do. */
export function describeDeleteAccountFailure(
  error: unknown,
): DeleteAccountFailure {
  if (error instanceof TRPCError) {
    if (error.code === "UNAUTHORIZED") return { kind: "signedOut" };
    // Photo cleanup failed: the whole delete was rolled back, the same call can be retried.
    if (error.code === "SERVICE_UNAVAILABLE") {
      return { kind: "retry", message: PHOTOS_ERROR };
    }
  }
  return { kind: "retry", message: GENERIC_ERROR };
}

/** The home page also checks that the visitor is signed out before showing the notice. */
export function isAccountDeletedNotice(
  searchParams: Record<string, string | string[] | undefined>,
): boolean {
  return searchParams.account === "deleted";
}
