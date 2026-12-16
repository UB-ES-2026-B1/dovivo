import {
  getAppUrl,
  getEmailSender,
  type EmailMessage,
} from "~/server/services/email";
import { escapeHtml } from "~/server/services/new-message-email";
import { RESET_LINK_TTL_MINUTES } from "~/lib/validators/auth";

/**
 * Email with the link to choose a new password (US-08). Same look as the other dovivo emails:
 * a short explanation, one clear button and the plain link for mail apps that hide buttons.
 */
export function passwordResetEmail(
  to: string,
  appUrl: string,
  token: string,
): EmailMessage {
  const link = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const intro =
    "We received a request to reset the password of your dovivo account. Click the button below to choose a new one.";
  const note = `This link expires in ${RESET_LINK_TTL_MINUTES} minutes and works only once. If you did not request it, you can ignore this email: your password will not change.`;

  const text = [
    "Hi,",
    "",
    intro,
    "",
    `Choose a new password: ${link}`,
    "",
    note,
    "",
    "— dovivo",
  ].join("\n");

  const href = escapeHtml(link);
  const html = `<!doctype html>
<html>
  <body style="margin: 0; padding: 24px 12px; background: #f8fafc; font-family: sans-serif; color: #1f2937; line-height: 1.5;">
    <div style="max-width: 480px; margin: 0 auto; padding: 32px 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
      <p style="margin: 0 0 24px; font-size: 24px; font-weight: bold; color: #047857;">dovivo</p>
      <h1 style="margin: 0 0 16px; font-size: 20px;">Reset your password</h1>
      <p style="margin: 0 0 24px;">${escapeHtml(intro)}</p>
      <p style="margin: 0 0 24px;">
        <a href="${href}" style="display: inline-block; padding: 12px 24px; border-radius: 9999px; background: #047857; color: #ffffff; font-weight: bold; text-decoration: none;">Choose a new password</a>
      </p>
      <p style="margin: 0 0 8px; font-size: 14px; color: #6b7280;">If the button doesn't work, copy this link into your browser:</p>
      <p style="margin: 0 0 24px; font-size: 14px; word-break: break-all;"><a href="${href}" style="color: #047857;">${href}</a></p>
      <p style="margin: 0; font-size: 14px; color: #6b7280;">${escapeHtml(note)}</p>
    </div>
  </body>
</html>`;

  return {
    to,
    subject: "Reset your dovivo password",
    text,
    html,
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
