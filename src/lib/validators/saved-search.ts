import { z } from "zod";

import { savedSearchFiltersSchema } from "./property";

export const MAX_SAVED_SEARCHES = 20;

const id = z.string().trim().min(1).max(50);

export const savedSearchListSchema = z.object({
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.object({ createdAt: z.date(), id }).optional(),
});

export const savedSearchIdSchema = z.object({ id });

export const createSavedSearchSchema = z.object({
  name: z.string().trim().min(1).max(100),
  filters: savedSearchFiltersSchema,
  alertsEnabled: z.boolean().default(true),
});

export const updateSavedSearchSchema = createSavedSearchSchema
  .partial()
  .extend({ id })
  .refine(
    ({ name, filters, alertsEnabled }) =>
      name !== undefined ||
      filters !== undefined ||
      alertsEnabled !== undefined,
    { message: "Change at least one field." },
  );

export type SavedSearchListInput = z.input<typeof savedSearchListSchema>;
export type SavedSearchIdInput = z.input<typeof savedSearchIdSchema>;
export type CreateSavedSearchInput = z.input<typeof createSavedSearchSchema>;
export type UpdateSavedSearchInput = z.input<typeof updateSavedSearchSchema>;
