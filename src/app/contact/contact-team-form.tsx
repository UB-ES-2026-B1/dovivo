"use client";

import { useActionState, useEffect, useRef } from "react";

import { Field } from "~/app/_components/form-field";
import { firstInvalidField, type ContactValues } from "~/app/_lib/team-contact";
import { sendContactMessage } from "~/app/contact/actions";
import { initialContactState } from "~/app/contact/form-state";

const submitClass =
  "w-full rounded-full bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60 sm:w-auto sm:px-6";

/** The server refuses longer messages (`sendContactSchema`). */
const MESSAGE_MAX_LENGTH = 5000;

/**
 * Form to write to the dovivo team (US-25.F1). The server action validates with the same schema as
 * `contact.send` and answers with an error per field, a form error (too many messages, server
 * error) keeping what was typed, or a confirmation. Works without JavaScript too (a plain POST to
 * the same action).
 */
export function ContactTeamForm({ prefill }: { prefill: ContactValues }) {
  const [state, formAction, isPending] = useActionState(
    sendContactMessage,
    initialContactState(prefill),
  );
  const confirmationRef = useRef<HTMLDivElement>(null);
  const formErrorRef = useRef<HTMLParagraphElement>(null);

  // Move the focus to what changed, so keyboard and screen reader users notice it.
  useEffect(() => {
    if (state.version === 0) return;
    if (state.sent) {
      confirmationRef.current?.focus();
      return;
    }
    const field = firstInvalidField(state.fieldErrors);
    if (field) document.getElementById(field)?.focus();
    else if (state.formError) formErrorRef.current?.focus();
  }, [state]);

  if (state.sent) {
    return (
      <div
        ref={confirmationRef}
        tabIndex={-1}
        role="status"
        className="mt-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 focus:outline-none"
      >
        <p className="font-medium">Message sent</p>
        <p className="mt-1 break-words">
          Thanks, {state.values.name.trim()}. The dovivo team will answer you at{" "}
          <strong className="break-all">{state.values.email.trim()}</strong> as
          soon as possible.
        </p>
        {/* A form, not a button with onClick, so it also works without JavaScript. */}
        <form action={formAction} className="mt-3">
          <input type="hidden" name="intent" value="again" />
          <input type="hidden" name="name" value={state.values.name} />
          <input type="hidden" name="email" value={state.values.email} />
          <button
            type="submit"
            disabled={isPending}
            className="font-medium text-emerald-800 underline hover:text-emerald-900 disabled:opacity-60"
          >
            Send another message
          </button>
        </form>
      </div>
    );
  }

  const messageErrors = state.fieldErrors?.message;
  const hasMessageError = !!messageErrors?.length;

  return (
    <form
      // React resets the form after the action: a new key makes the fields show `values` again.
      key={state.version}
      action={formAction}
      noValidate
      aria-label="Contact the dovivo team"
      className="mt-6 space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          name="name"
          autoComplete="name"
          defaultValue={state.values.name}
          errors={state.fieldErrors?.name}
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.values.email}
          errors={state.fieldErrors?.email}
        />
      </div>
      <Field
        label="Subject"
        name="subject"
        defaultValue={state.values.subject}
        errors={state.fieldErrors?.subject}
      />
      <div>
        <label htmlFor="message" className="block text-sm font-medium">
          Message
        </label>
        <textarea
          id="message"
          name="message"
          rows={7}
          // A bit over the limit, so pasting a long text shows the error instead of cutting it.
          maxLength={MESSAGE_MAX_LENGTH + 100}
          defaultValue={state.values.message}
          placeholder="Tell us how we can help you."
          aria-invalid={hasMessageError}
          aria-describedby={hasMessageError ? "message-error" : "message-hint"}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus:border-emerald-700 focus:outline-none aria-invalid:border-red-500"
        />
        {hasMessageError ? (
          <p id="message-error" className="mt-1 text-sm text-red-600">
            {messageErrors[0]}
          </p>
        ) : (
          <p id="message-hint" className="mt-1 text-xs text-slate-500">
            Up to {MESSAGE_MAX_LENGTH} characters.
          </p>
        )}
      </div>

      {state.formError && (
        <p
          ref={formErrorRef}
          tabIndex={-1}
          role="alert"
          className="text-sm break-words text-red-600 focus:outline-none"
        >
          {state.formError}
        </p>
      )}

      <button type="submit" disabled={isPending} className={submitClass}>
        {isPending ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
