"use client";

import { useActionState, useEffect, useRef } from "react";

import { secondaryActionClass } from "~/app/_lib/action-styles";
import { setAlerts } from "~/app/saved-searches/actions";
import { initialAlertsState } from "~/app/saved-searches/form-state";

/**
 * Turns the email alerts of a saved search on or off (US-16.F2). The action refreshes the list in
 * its own response, so the new status arrives with it and the result shows under the button.
 */
export function AlertsForm({
  id,
  name,
  alertsEnabled,
}: {
  id: string;
  name: string;
  alertsEnabled: boolean;
}) {
  const [state, formAction, isPending] = useActionState(
    setAlerts,
    initialAlertsState,
  );
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The button is disabled while saving and loses the focus: give it back.
  useEffect(() => {
    if (state.message ?? state.error) buttonRef.current?.focus();
  }, [state]);

  return (
    <form action={formAction} className="mt-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="alerts" value={alertsEnabled ? "off" : "on"} />
      <button
        ref={buttonRef}
        type="submit"
        disabled={isPending}
        aria-label={`${alertsEnabled ? "Pause" : "Turn on"} alerts for "${name}"`}
        className={`${secondaryActionClass} disabled:opacity-60`}
      >
        {isPending
          ? "Saving…"
          : alertsEnabled
            ? "Pause alerts"
            : "Turn on alerts"}
      </button>
      {state.error && !isPending && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state.message && !isPending && (
        <p role="status" className="mt-2 text-sm text-emerald-800">
          {state.message}
        </p>
      )}
    </form>
  );
}
