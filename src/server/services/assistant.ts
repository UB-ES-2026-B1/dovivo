import { TRPCError } from "@trpc/server";

import {
  ASSISTANT_MAX_REPLY_LENGTH,
  type AssistantChatInput,
} from "~/lib/validators/assistant";
import { ASSISTANT_FAQ } from "./assistant-faq";
import { type AssistantProvider } from "./assistant-provider";
import { createSearchListingsTool } from "./assistant-search";
import { type PropertyListDb } from "./property-list";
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

When the user is looking for a home, use search_listings with the filters they gave. Unless they
ask for another order, sort by price, cheapest first. The listings you find are shown to the user
as cards under your answer, with photo, price and link: introduce them in one or two sentences
(for example, which one is cheapest and where) without repeating every detail or writing links.
If nothing matches, say so and suggest which filter they could relax; don't search again on your
own. Never mention a listing you didn't get from search_listings.

You can't see the user's account, their own listings or chats, and you can't do anything for
them: you only explain and search. Never invent features, prices, listings, rules or links.

<faq>
${ASSISTANT_FAQ}
</faq>`;

/**
 * The reply as the widget may send it back: never longer than `ASSISTANT_MAX_REPLY_LENGTH`, or the
 * next message of the conversation would be rejected. Cut at a space, with an ellipsis.
 */
export function fitReply(text: string): string {
  if (text.length <= ASSISTANT_MAX_REPLY_LENGTH) return text;
  const head = text.slice(0, ASSISTANT_MAX_REPLY_LENGTH - 1);
  const lastSpace = head.search(/\s\S*$/);
  return `${(lastSpace > 0 ? head.slice(0, lastSpace) : head).trimEnd()}…`;
}

const REFUSED_REPLY =
  "Sorry, I can't help with that. If you need something about dovivo, the team can help you.";

export async function chatWithAssistant(
  db: PropertyListDb,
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

  const search = createSearchListingsTool(db);
  let answer: Awaited<ReturnType<AssistantProvider["complete"]>>;
  try {
    answer = await provider.complete({
      system: ASSISTANT_SYSTEM_PROMPT,
      messages,
      tools: [search.tool],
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

  if (answer.refused) {
    return { reply: REFUSED_REPLY, suggestContact: true, listings: [] };
  }

  // The cards come from the last search, never from the model's text.
  const listings = search.found();
  const suggestContact = answer.text.includes(CONTACT_MARKER);
  const reply = fitReply(answer.text.replaceAll(CONTACT_MARKER, "").trim());
  if (!reply) {
    return listings.length > 0
      ? { reply: "Here are some options:", suggestContact, listings }
      : {
          reply:
            "Sorry, I don't know the answer. The dovivo team can help you.",
          suggestContact: true,
          listings,
        };
  }
  return { reply, suggestContact, listings };
}
