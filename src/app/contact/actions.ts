"use server";

import {
  contactSendError,
  EMPTY_CONTACT_VALUES,
  readContactForm,
} from "~/app/_lib/team-contact";
import { type ContactFormState } from "~/app/contact/form-state";
import { api } from "~/trpc/server";

/**
 * "Contact us" (US-25.F1): sends the message to the dovivo team with `contact.send`. As a form
 * action it also works without JavaScript. On any error the fields keep what was typed.
 */
export async function sendContactMessage(
  previous: ContactFormState,
  form: FormData,
): Promise<ContactFormState> {
  const version = previous.version + 1;

  // "Send another message" on the confirmation: an empty form that keeps the name and email.
  if (form.get("intent") === "again") {
    const { values } = readContactForm(form);
    return {
      values: {
        ...EMPTY_CONTACT_VALUES,
        name: values.name,
        email: values.email,
      },
      version,
    };
  }

  const { values, input, fieldErrors } = readContactForm(form);
  if (!input) return { values, fieldErrors, version };

  try {
    await api.contact.send(input);
  } catch (error) {
    // Never log the error itself: it may contain the sender's details.
    console.error("contact.send failed");
    return { values, formError: contactSendError(error), version };
  }

  return { values, sent: true, version };
}
