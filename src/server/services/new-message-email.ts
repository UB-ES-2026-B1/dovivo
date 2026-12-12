import { type EmailMessage } from "~/server/services/email";

/**
 * Email to the advertiser when someone writes about one of their listings (US-21.B2): the
 * message and a link to the listing. Same language as the rest of the app (English) until the
 * team decides otherwise (contract §7, "Idioma i format dels missatges").
 *
 * The sender's email or phone are never included: contact data stays inside dovivo.
 */
export type NewMessageEmailInput = {
  advertiserName: string | null;
  senderName: string | null;
  listingTitle: string;
  listingUrl: string;
  body: string;
};

/** Link to a listing's detail page. `appUrl` has no trailing slash (see `getAppUrl`). */
export function listingUrl(appUrl: string, propertyId: string): string {
  return `${appUrl}/properties/${encodeURIComponent(propertyId)}`;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** User text goes into the HTML as text, never as markup. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** One line: a title with line breaks can't add lines to the subject. */
export function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function newMessageEmail(
  to: string,
  input: NewMessageEmailInput,
): EmailMessage {
  return renderMessage(to, {
    ...input,
    recipientName: input.advertiserName,
    intro: "sent you a message about your listing",
    linkLabel: "See the listing",
    url: input.listingUrl,
  });
}

// Remove address-like tokens even when a user typed them into a name, title or message.
const redactAddresses = (value: string) =>
  value.replace(/\S+/gu, (word) => (word.includes("@") ? "[redacted]" : word));

export type ReplyEmailInput = {
  senderName: string | null;
  listingTitle: string;
  body: string;
  conversationId: string;
};

export function replyEmail(
  to: string,
  input: ReplyEmailInput & { appUrl: string },
): EmailMessage {
  const chars = Array.from(oneLine(redactAddresses(input.body)));
  return renderMessage(to, {
    recipientName: null,
    senderName: redactAddresses(input.senderName ?? ""),
    listingTitle: redactAddresses(input.listingTitle),
    body: chars.slice(0, 120).join("") + (chars.length > 120 ? "…" : ""),
    intro: "replied about",
    linkLabel: "Open the chat",
    url: `${input.appUrl}/chats/${encodeURIComponent(input.conversationId)}`,
  });
}

function renderMessage(
  to: string,
  {
    recipientName,
    senderName,
    listingTitle,
    body,
    intro,
    linkLabel,
    url,
  }: Pick<NewMessageEmailInput, "senderName" | "listingTitle" | "body"> & {
    recipientName: string | null;
    intro: string;
    linkLabel: string;
    url: string;
  },
): EmailMessage {
  const title = oneLine(listingTitle);
  const sender = oneLine(senderName ?? "") || "A dovivo user";
  const greeting = recipientName?.trim()
    ? `Hi ${oneLine(recipientName)},`
    : "Hi,";

  const text = [
    greeting,
    "",
    `${sender} ${intro} "${title}":`,
    "",
    body,
    "",
    `${linkLabel}: ${url}`,
    "",
    "— dovivo",
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="font-family: sans-serif; color: #1f2937; line-height: 1.5;">
    <p>${escapeHtml(greeting)}</p>
    <p><strong>${escapeHtml(sender)}</strong> ${intro}
      <strong>${escapeHtml(title)}</strong>:</p>
    <blockquote style="margin: 16px 0; padding: 12px 16px; border-left: 4px solid #d1d5db; white-space: pre-wrap;">${escapeHtml(body)}</blockquote>
    <p><a href="${escapeHtml(url)}">${linkLabel}</a></p>
    <p style="color: #6b7280;">— dovivo</p>
  </body>
</html>`;

  return {
    to,
    subject: `New message about "${title}"`,
    text,
    html,
  };
}
