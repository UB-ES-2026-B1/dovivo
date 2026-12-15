import { TRPCError } from "@trpc/server";

import {
  sendContactSchema,
  type SendContactInput,
} from "~/lib/validators/contact";

/**
 * "Contact us" page (US-25.F1): the logic behind the form that writes to the dovivo team, kept out
 * of the server action so it can be unit tested without Next. The checks use `sendContactSchema`,
 * the same one as `contact.send`, so the form never sends something the server would refuse.
 */

export const CONTACT_PATH = "/contact";

export const CONTACT_FIELDS = ["name", "email", "subject", "message"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

/** What the user typed in each field, to show it again after an error. */
export type ContactValues = Record<ContactField, string>;
export type ContactFieldErrors = Partial<Record<ContactField, string[]>>;

export const EMPTY_CONTACT_VALUES: ContactValues = {
  name: "",
  email: "",
  subject: "",
  message: "",
};

export const CONTACT_GENERIC_ERROR =
  "Your message couldn't be sent. Please try again.";
export const CONTACT_TOO_MANY_ERROR =
  "You have sent too many messages. Wait a few minutes and try again.";

/** A form value as text: a missing field or a file counts as an empty string. */
function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Reads the contact form. `values` is what the user typed (to show it again); `input` is only set
 * when it is valid for `contact.send`, already trimmed by the schema.
 */
export function readContactForm(form: FormData): {
  values: ContactValues;
  input?: SendContactInput;
  fieldErrors?: ContactFieldErrors;
} {
  const values: ContactValues = {
    name: text(form, "name"),
    email: text(form, "email"),
    subject: text(form, "subject"),
    message: text(form, "message"),
  };
  const parsed = sendContactSchema.safeParse(values);
  if (!parsed.success) {
    return { values, fieldErrors: parsed.error.flatten().fieldErrors };
  }
  return { values, input: parsed.data };
}

/**
 * The name and email to start the form with: the account's when signed in (they can still be
 * changed), empty otherwise. A missing name stays empty instead of showing "null".
 */
export function contactPrefill(
  user: { name?: string | null; email?: string | null } | null | undefined,
): ContactValues {
  return {
    ...EMPTY_CONTACT_VALUES,
    name: user?.name ?? "",
    email: user?.email ?? "",
  };
}

/** The message to show when `contact.send` fails. Never includes the error's own text. */
export function contactSendError(error: unknown): string {
  if (error instanceof TRPCError && error.code === "TOO_MANY_REQUESTS") {
    return CONTACT_TOO_MANY_ERROR;
  }
  return CONTACT_GENERIC_ERROR;
}

/** The first field with an error, in the order they appear on the page, to move the focus there. */
export function firstInvalidField(
  errors: ContactFieldErrors | undefined,
): ContactField | null {
  if (!errors) return null;
  return CONTACT_FIELDS.find((field) => !!errors[field]?.length) ?? null;
}
