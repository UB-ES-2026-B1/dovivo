// Not in `delete-account-actions.ts`: a "use server" file can only export async functions.

export type DeleteAccountState = {
  /** Shown above the buttons; nothing was deleted and the user can try again. */
  error?: string;
  /** The confirmation was missing or belongs to a different account. */
  confirmError?: string;
  /**
   * Only with JavaScript (the dialog), where the client finishes: "deleted" goes home with the
   * notice, "signedOut" (no session any more, see the action) goes home as a visitor.
   */
  done?: "deleted" | "signedOut";
};

export const initialDeleteAccountState: DeleteAccountState = {};
