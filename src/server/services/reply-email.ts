import { getAppUrl, getEmailSender } from "./email";
import { replyEmail, type ReplyEmailInput } from "./new-message-email";

export async function sendReplyEmail(to: string, input: ReplyEmailInput) {
  try {
    const sender = getEmailSender();
    if (!sender) {
      console.warn(
        `[conversation.reply] SMTP not configured for conversation ${input.conversationId}`,
      );
      return;
    }
    await sender.send(replyEmail(to, { ...input, appUrl: getAppUrl() }));
  } catch {
    // SMTP errors may contain addresses. Log only the conversation id.
    console.warn(
      `[conversation.reply] Could not send email for conversation ${input.conversationId}`,
    );
  }
}
