import Link from "next/link";

import { describePreferences } from "~/app/_lib/preferences";
import { type SetPreferenceInput } from "~/lib/validators/preference";

const linkClass =
  "font-medium text-emerald-700 underline-offset-4 hover:underline";

/**
 * Says why a signed-in user sees these homes when they haven't searched for anything (US-15): the
 * listing is filtered by their saved preferences, with a way out, or shows everything, with a way
 * back. Without saved preferences it invites them to set them. Plain links, no JavaScript needed.
 */
export function PreferencesNotice({
  defaults,
  applied,
  hasSaved,
  showAllHref,
  defaultsHref,
}: {
  /** The saved filters this page applies by default (`{}` if none applies here). */
  defaults: SetPreferenceInput;
  /** Whether the list on screen is filtered by them. */
  applied: boolean;
  /** Whether the user has saved any preference, even if none applies to this page. */
  hasSaved: boolean;
  showAllHref: string;
  defaultsHref: string;
}) {
  const description = describePreferences(defaults).join(" · ");

  if (!hasSaved) {
    return (
      <p className="mb-8 text-sm text-slate-600">
        Looking for something specific?{" "}
        <Link href="/preferences" className={linkClass}>
          Set your preferences
        </Link>{" "}
        and we&apos;ll show you matching homes by default.
      </p>
    );
  }
  if (!description) return null;

  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-slate-700">
      <p className="min-w-0 break-words">
        {applied ? (
          <>
            Showing homes that match your preferences:{" "}
            <span className="font-medium text-slate-900">{description}</span>
          </>
        ) : (
          "Your preferences are not applied to this list."
        )}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Link
          href={applied ? showAllHref : defaultsHref}
          scroll={false}
          className={linkClass}
        >
          {applied ? "Show all homes" : "Use my preferences"}
        </Link>
        <Link href="/preferences" className={linkClass}>
          Edit preferences
        </Link>
      </div>
    </div>
  );
}
