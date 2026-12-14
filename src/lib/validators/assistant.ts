import { z } from "zod";

/**
 * Shared zod schemas for the dovivo assistant (chatbot, US-24). The app doesn't store the
 * conversation: the widget sends the whole of it on every message.
 */
export const ASSISTANT_MAX_MESSAGES = 20;
export const ASSISTANT_MAX_MESSAGE_LENGTH = 1000;

export const assistantRoleSchema = z.enum(["user", "assistant"]);

export const assistantMessageSchema = z.object({
  role: assistantRoleSchema,
  content: z
    .string()
    .trim()
    .min(1, "Write a message.")
    .max(
      ASSISTANT_MAX_MESSAGE_LENGTH,
      `Messages must be ${ASSISTANT_MAX_MESSAGE_LENGTH} characters or fewer.`,
    ),
});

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
