import {
  ASSISTANT_MAX_MESSAGES,
  assistantMessageSchema,
  type AssistantMessage,
} from "~/lib/validators/assistant";

import type { RouterOutputs } from "~/trpc/react";

/** A listing found by the assistant's search (US-24.B2), shown as a small card. */
export type AssistantListing =
  RouterOutputs["assistant"]["chat"]["listings"][number];

/**
 * A message shown in the widget: the assistant's may suggest the contact form (US-25) and carry
 * the listings its search found. Only `role` and `content` are sent back to the server.
 */
export type ChatEntry = AssistantMessage & {
  suggestContact?: boolean;
  listings?: AssistantListing[];
};

/** Whether one more user message fits in `assistant.chat`'s limit. */
export function canContinue(entries: readonly ChatEntry[]): boolean {
  return entries.length + 1 <= ASSISTANT_MAX_MESSAGES;
}

/**
 * The conversation to send for a new user message, or the error to show next to the box. Uses
 * the server's schema, so the messages match and nothing invalid is sent.
 */
export function nextConversation(
  entries: readonly ChatEntry[],
  draft: string,
): { ok: true; messages: AssistantMessage[] } | { ok: false; error: string } {
  if (!canContinue(entries)) {
    return {
      ok: false,
      error: "This conversation is too long. Start a new one.",
    };
  }
  const parsed = assistantMessageSchema.safeParse({
    role: "user",
    content: draft,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Write a message.",
    };
  }
  return {
    ok: true,
    messages: [
      ...entries.map(({ role, content }) => ({ role, content })),
      parsed.data,
    ],
  };
}

/** What to tell the user when `assistant.chat` fails, from the tRPC error code. */
export function assistantErrorMessage(
  code: string | undefined,
  serverMessage?: string,
): string {
  switch (code) {
    case "PRECONDITION_FAILED":
      return "The assistant isn't available right now. Please try again later.";
    case "TOO_MANY_REQUESTS":
      return (
        serverMessage ??
        "You have sent many messages to the assistant today. Try again tomorrow."
      );
    case "UNAUTHORIZED":
      return "Your session has ended. Sign in again to use the assistant.";
    case "BAD_REQUEST":
      return "This conversation can't be sent. Start a new one.";
    default:
      return "The assistant couldn't answer. Please try again.";
  }
}
