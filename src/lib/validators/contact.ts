import { z } from "zod";

/**
 * Shared zod schemas for messages to the dovivo team (contact form, US-25). Used by the tRPC
 * router (server-side validation) and can be reused by frontend forms so both sides stay in sync.
 *
 * Keep the enum values aligned with `prisma/schema.prisma`.
 */
export const contactStatusSchema = z.enum(["OPEN", "ANSWERED", "CLOSED"]);

export type ContactStatus = z.infer<typeof contactStatusSchema>;

export const sendContactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(100, "Your name must be 100 characters or fewer."),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(254, "Your email address must be 254 characters or fewer."),
  subject: z
    .string()
    .trim()
    .min(1, "Enter a subject.")
    .max(150, "The subject must be 150 characters or fewer."),
  message: z
    .string()
    .trim()
    .min(1, "Write a message.")
    .max(5000, "Your message must be 5000 characters or fewer."),
});

export type SendContactInput = z.infer<typeof sendContactSchema>;
