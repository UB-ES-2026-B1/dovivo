import {
  getAppUrl,
  getEmailSender,
  type EmailMessage,
} from "~/server/services/email";
import { escapeHtml } from "~/server/services/new-message-email";

export function passwordResetEmail(
  to: string,
  appUrl: string,
  token: string,
): EmailMessage {
  const link = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const note =
    "This link expires in 60 minutes. If you did not request it, you can ignore this email.";
  return {
    to,
    subject: "Reset your dovivo password",
    text: `Reset your password: ${link}\n\n${note}`,
    html: `<p><a href="${escapeHtml(link)}">Reset your password</a></p><p>${note}</p>`,
  };
}

export async function sendPasswordResetEmail(to: string, token: string) {
  try {
    const sender = getEmailSender();
    if (!sender) {
      console.warn("Password reset email not sent: SMTP is not configured.");
      return;
    }
    await sender.send(passwordResetEmail(to, getAppUrl(), token));
  } catch {
    // Transport errors can include the recipient or message; never log the raw error.
    console.error("Password reset email delivery failed.");
  }
}
