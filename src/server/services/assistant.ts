import { TRPCError } from "@trpc/server";

import { type AssistantChatInput } from "~/lib/validators/assistant";
import { ASSISTANT_FAQ } from "./assistant-faq";
import { type AssistantProvider } from "./assistant-provider";
import { type RateLimiter } from "./rate-limit";

/**
 * The model ends its answer with this line when the FAQ doesn't cover the question. It is
 * removed from the reply and turned into `suggestContact`, so the widget can link to the
 * contact form (US-25).
 */
export const CONTACT_MARKER = "[[CONTACT]]";

export const ASSISTANT_SYSTEM_PROMPT = `You are the help assistant of dovivo, a website to buy, rent and publish homes.

Answer questions about how dovivo works using only the FAQ below. Be brief and friendly, and
answer in the same language as the user's last message. The chat shows plain text: don't use
Markdown (no **bold**, headings or tables); for steps, use short lines starting with "- ".

If the FAQ doesn't answer the question, say so in one sentence, without guessing, and end your
answer with this exact line: ${CONTACT_MARKER}
Do the same for requests about a specific account, listing or payment, which only the team can
handle.

You can't see the user's account, listings or chats, and you can't do anything for them: you
only explain. Never invent features, prices, listings, rules or links that aren't in the FAQ.

<faq>
${ASSISTANT_FAQ}
</faq>`;

const REFUSED_REPLY =
  "Sorry, I can't help with that. If you need something about dovivo, the team can help you.";

export async function chatWithAssistant(
  provider: AssistantProvider | null,
  userId: string,
  { messages }: AssistantChatInput,
  limiter: Pick<RateLimiter, "check" | "refund">,
) {
  if (!provider) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "The assistant is not available right now.",
    });
  }
  if (!limiter.check(userId).allowed) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message:
        "You have sent many messages to the assistant today. Try again tomorrow.",
    });
  }

  let answer: Awaited<ReturnType<AssistantProvider["complete"]>>;
  try {
    answer = await provider.complete({
      system: ASSISTANT_SYSTEM_PROMPT,
      messages,
    });
  } catch (error) {
    limiter.refund(userId);
    // Only the error type: the message may quote the conversation.
    console.warn(
      `[assistant.chat] Provider request failed (${error instanceof Error ? error.name : typeof error})`,
    );
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "The assistant couldn't answer. Please try again.",
    });
  }

  if (answer.refused) return { reply: REFUSED_REPLY, suggestContact: true };

  const suggestContact = answer.text.includes(CONTACT_MARKER);
  const reply = answer.text.replaceAll(CONTACT_MARKER, "").trim();
  if (!reply) {
    return {
      reply: "Sorry, I don't know the answer. The dovivo team can help you.",
      suggestContact: true,
    };
  }
  return { reply, suggestContact };
}
