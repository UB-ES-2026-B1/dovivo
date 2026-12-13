import { type FavouriteAvailability } from "~/app/_lib/favourite-text";
import { safeCallbackUrl } from "~/app/_lib/safe-callback-url";
import { messageBodySchema } from "~/lib/validators/conversation";

/**
 * Logic of "My chats" and the chat page (US-22.F1 / F2), kept out of the React components so it
 * can be tested on its own. Plain shapes instead of the tRPC types, as `favourite-text.ts`, so
 * this file stays importable from unit tests without loading the React client.
 */

export const CHATS_PATH = "/chats";

/** Every this many ms the open chat asks for new messages (ADR 0003: polling, a few seconds). */
export const CHAT_POLL_INTERVAL_MS = 5000;

/** Dates are shown in the team's time zone, so the server and the browser render the same text. */
const TIME_ZONE = "Europe/Madrid";
const LOCALE = "en-GB";

export function chatHref(conversationId: string): string {
  return `${CHATS_PATH}/${encodeURIComponent(conversationId)}`;
}

/** The login, coming back to the inbox or to a chat afterwards. */
export function loginToChatHref(returnTo: string): string {
  return `/login?callbackUrl=${encodeURIComponent(safeCallbackUrl(returnTo))}`;
}

/**
 * Badge for a chat about a listing that can't be visited as usual (US-22: "marcats com a no
 * disponibles"). The chat API doesn't say whether it was for sale or for rent, so a closed one
 * is just "Closed". `null` for an available listing.
 */
export function chatAvailabilityLabel(
  availability: FavouriteAvailability,
): string | null {
  switch (availability) {
    case "AVAILABLE":
      return null;
    case "RESERVED":
      return "Reserved";
    case "CLOSED":
      return "Closed";
    case "UNAVAILABLE":
      return "No longer available";
  }
}

function dayKey(date: Date): string {
  return date.toLocaleDateString(LOCALE, {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function yearOf(date: Date): string {
  return date.toLocaleDateString(LOCALE, {
    timeZone: TIME_ZONE,
    year: "numeric",
  });
}

/**
 * Short date for the inbox: the time for today ("14:05"), the day for this year ("6 Dec") and
 * the full date before ("6 Dec 2025").
 */
export function inboxDate(date: Date, now: Date = new Date()): string {
  if (dayKey(date) === dayKey(now)) {
    return date.toLocaleTimeString(LOCALE, {
      timeZone: TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString(LOCALE, {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    ...(yearOf(date) !== yearOf(now) && { year: "numeric" }),
  });
}

/** Time under a message bubble: "14:05" today, "6 Dec, 14:05" otherwise (year if not this one). */
export function messageTime(date: Date, now: Date = new Date()): string {
  const time = date.toLocaleTimeString(LOCALE, {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
  if (dayKey(date) === dayKey(now)) return time;
  return `${inboxDate(date, now)}, ${time}`;
}

/** Number in the unread badge: never more than "99+", so it fits. */
export function unreadBadge(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** What a screen reader hears for the badge. */
export function unreadLabel(count: number): string {
  return count === 1 ? "1 unread message" : `${count} unread messages`;
}

/** Preview line of the inbox: "You: …" for the user's own last message. */
export function lastMessagePreview(
  lastMessage: { senderId: string; preview: string } | null,
  userId: string,
): string {
  if (!lastMessage) return "No messages yet";
  return lastMessage.senderId === userId
    ? `You: ${lastMessage.preview}`
    : lastMessage.preview;
}

/** First letter of a name for the avatar when the user has no picture. */
export function initial(name: string | null): string {
  const first = Array.from(name?.trim() ?? "")[0];
  return first ? first.toLocaleUpperCase() : "?";
}

export function displayName(name: string | null): string {
  const trimmed = name?.trim();
  // An empty name falls back too, so no `??`.
  if (trimmed) return trimmed;
  return "dovivo user";
}

type ChatMessage = { id: string; senderId: string; readAt: Date | null };

/**
 * The messages of the loaded pages in reading order. `conversation.messages` gives the latest
 * page first, each page oldest first, so older pages go before. A message can be in two pages
 * while new ones arrive during polling: it stays where it's first seen, with the newer page's copy.
 */
export function chronologicalMessages<T extends { id: string }>(
  pages: readonly { items: readonly T[] }[],
): T[] {
  // A message repeated across pages keeps its place but takes the copy from the newer page, which
  // is the one refetched most recently (e.g. it now says "Seen").
  const byId = new Map<string, T>();
  for (const page of [...pages].reverse()) {
    for (const message of page.items) byId.set(message.id, message);
  }
  return [...byId.values()];
}

/**
 * Id to pass to `conversation.markRead` after showing `messages` (in reading order): the newest
 * shown, when at least one received message is still unread. `null` when there is nothing to mark,
 * so polling doesn't send a mutation every few seconds.
 */
export function markReadBoundary(
  messages: readonly ChatMessage[],
  userId: string,
): string | null {
  const hasUnread = messages.some(
    (message) => message.senderId !== userId && message.readAt === null,
  );
  if (!hasUnread) return null;
  return messages.at(-1)?.id ?? null;
}

/** Same check as the server (`messageBodySchema`): the error to show, or `null` if it can be sent. */
export function checkReply(text: string): string | null {
  const parsed = messageBodySchema.safeParse(text);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? null);
}

export const GENERIC_REPLY_ERROR =
  "Your message couldn't be sent. Please try again.";

/** What to do when `conversation.reply` fails. The typed text is always kept. */
export type ReplyFailure =
  | { kind: "login" }
  | { kind: "field"; message: string }
  | { kind: "form"; message: string };

type ErrorShape = {
  message?: unknown;
  data?: {
    code?: string;
    zodError?: { fieldErrors?: Record<string, string[] | undefined> } | null;
  } | null;
};

/** Turns a `conversation.reply` error into what the form shows (docs/api.md, "My chats"). */
export function replyFailure(error: unknown): ReplyFailure {
  const shape: ErrorShape =
    typeof error === "object" && error !== null ? error : {};
  switch (shape.data?.code) {
    case "UNAUTHORIZED":
      return { kind: "login" };
    case "BAD_REQUEST": {
      const message = shape.data.zodError?.fieldErrors?.body?.[0];
      return message
        ? { kind: "field", message }
        : { kind: "form", message: GENERIC_REPLY_ERROR };
    }
    case "NOT_FOUND":
      return { kind: "form", message: "This chat isn't available any more." };
    case "TOO_MANY_REQUESTS":
      return {
        kind: "form",
        message: "You've sent too many messages. Please try again later.",
      };
    default:
      return { kind: "form", message: GENERIC_REPLY_ERROR };
  }
}
