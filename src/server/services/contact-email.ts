import { env } from "~/env";
import { type SendContactInput } from "~/lib/validators/contact";
import { getEmailSender, type EmailMessage } from "~/server/services/email";
import { escapeHtml } from "~/server/services/new-message-email";

function contactEmail(
  to: string,
  { name, email, subject, message }: SendContactInput,
): EmailMessage {
  return {
    to,
    replyTo: email,
    subject: `[dovivo] ${subject.replace(/\s+/g, " ")}`,
    text: `From: ${name} <${email}>\nSubject: ${subject}\n\n${message}`,
    html: `<p>From: ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p>
<p>Subject: ${escapeHtml(subject)}</p>
<blockquote style="white-space: pre-wrap;">${escapeHtml(message)}</blockquote>`,
  };
}

/** Called after persistence. Log the message id, never the sender's details. */
export async function notifyContactTeam(id: string, input: SendContactInput) {
  try {
    const to = env.CONTACT_EMAIL;
    if (!to) {
      console.warn(
        `[contact.send] CONTACT_EMAIL not configured for message ${id}`,
      );
      return;
    }
    const sender = getEmailSender();
    if (!sender) {
      console.warn(`[contact.send] SMTP not configured for message ${id}`);
      return;
    }
    await sender.send(contactEmail(to, input));
  } catch {
    console.warn(`[contact.send] Could not email the team for message ${id}`);
  }
}
