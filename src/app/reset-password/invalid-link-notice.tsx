import Link from "next/link";

import { FORGOT_PASSWORD_PATH } from "~/app/_lib/password-recovery";
import { RESET_LINK_TTL_MINUTES } from "~/lib/validators/auth";

/**
 * Shown instead of the form when the reset link can't work: missing token, or the API said it is
 * unknown, used, replaced by a newer one or expired. Offers to request a new link (US-08).
 */
export function InvalidLinkNotice() {
  return (
    <div className="mt-6 space-y-4">
      <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
        This link is not valid any more. Reset links work only once, expire
        after {RESET_LINK_TTL_MINUTES} minutes, and only the newest one you
        requested works.
      </p>
      <Link
        href={FORGOT_PASSWORD_PATH}
        className="inline-block rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800"
      >
        Request a new link
      </Link>
    </div>
  );
}
