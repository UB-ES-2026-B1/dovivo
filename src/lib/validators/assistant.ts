import { z } from "zod";

/**
 * Shared zod schemas for the dovivo assistant (chatbot, US-24). The app doesn't store the
 * conversation: the widget sends the whole of it on every message.
 */
export const ASSISTANT_MAX_MESSAGES = 20;
/** What the user can type in one message. */
export const ASSISTANT_MAX_MESSAGE_LENGTH = 1000;
/**
 * The longest assistant reply the server sends back (`chatWithAssistant` cuts anything longer).
 * The widget sends the replies again with every message, so the schema must accept them all.
 */
export const ASSISTANT_MAX_REPLY_LENGTH = 6000;

export const assistantRoleSchema = z.enum(["user", "assistant"]);

const messageContent = (max: number) =>
  z
    .string()
    .trim()
    .min(1, "Write a message.")
    .max(max, `Messages must be ${max} characters or fewer.`);

export const assistantMessageSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    content: messageContent(ASSISTANT_MAX_MESSAGE_LENGTH),
  }),
  z.object({
    role: z.literal("assistant"),
    content: messageContent(ASSISTANT_MAX_REPLY_LENGTH),
  }),
]);

export const assistantChatSchema = z.object({
  messages: z
    .array(assistantMessageSchema)
    .min(1)
    .max(
      ASSISTANT_MAX_MESSAGES,
      "This conversation is too long. Start a new one.",
    )
    // Turns alternate and start and end with the user: the last message is the one to answer.
    .refine(
      (messages) =>
        messages.every(
          (message, index) =>
            message.role === (index % 2 === 0 ? "user" : "assistant"),
        ) && messages.length % 2 === 1,
      "Messages must alternate, starting and ending with the user.",
    ),
});

export type AssistantMessage = z.infer<typeof assistantMessageSchema>;
export type AssistantChatInput = z.infer<typeof assistantChatSchema>;
