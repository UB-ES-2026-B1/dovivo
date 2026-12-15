import { env } from "~/env";
import { type SendContactInput } from "~/lib/validators/contact";
import { getEmailSender, type EmailMessage } from "~/server/services/email";
import { escapeHtml, oneLine } from "~/server/services/new-message-email";

/**
 * Email to the dovivo team with a message from the contact form (US-25). Same look as the other
 * dovivo emails (see `password-reset-email.ts`): the sender's details, the message in a box and one
 * clear button to answer. Replying from the mail app also works, thanks to `replyTo`.
 */
export function contactEmail(
  to: string,
  { name, email, subject, message }: SendContactInput,
): EmailMessage {
  const sender = oneLine(name);
  const title = oneLine(subject);
  const replyHref = `mailto:${email}?subject=${encodeURIComponent(`Re: ${title}`)}`;

  const text = [
    "New message from the dovivo contact form.",
    "",
    `From: ${sender} <${email}>`,
    `Subject: ${title}`,
    "",
    message,
    "",
    "Reply to this email to answer them.",
    "",
    "— dovivo",
  ].join("\n");

  const label =
    "margin: 0; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280;";
  const html = `<!doctype html>
<html>
  <body style="margin: 0; padding: 24px 12px; background: #f8fafc; font-family: sans-serif; color: #1f2937; line-height: 1.5;">
    <div style="max-width: 480px; margin: 0 auto; padding: 32px 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
      <p style="margin: 0 0 24px; font-size: 24px; font-weight: bold; color: #047857;">dovivo</p>
      <h1 style="margin: 0 0 8px; font-size: 20px;">New message from the contact form</h1>
      <p style="margin: 0 0 24px; color: #6b7280;">Someone wrote to the dovivo team. Their details and message are below.</p>
      <p style="${label}">From</p>
      <p style="margin: 0 0 16px; word-break: break-word;">${escapeHtml(sender)} &lt;<a href="mailto:${escapeHtml(email)}" style="color: #047857;">${escapeHtml(email)}</a>&gt;</p>
      <p style="${label}">Subject</p>
      <p style="margin: 0 0 16px; font-weight: bold; word-break: break-word;">${escapeHtml(title)}</p>
      <p style="${label}">Message</p>
      <div style="margin: 4px 0 24px; padding: 16px; background: #f8fafc; border-left: 4px solid #047857; border-radius: 8px; white-space: pre-wrap; word-break: break-word;">${escapeHtml(message)}</div>
      <p style="margin: 0 0 24px;">
        <a href="${escapeHtml(replyHref)}" style="display: inline-block; padding: 12px 24px; border-radius: 9999px; background: #047857; color: #ffffff; font-weight: bold; text-decoration: none;">Reply to ${escapeHtml(sender)}</a>
      </p>
      <p style="margin: 0; font-size: 14px; color: #6b7280;">You can also just reply to this email: the answer goes to ${escapeHtml(email)}.</p>
    </div>
  </body>
</html>`;

  return {
    to,
    replyTo: email,
    subject: `[dovivo] ${title}`,
    text,
    html,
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
