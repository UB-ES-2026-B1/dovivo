import { z } from "zod";

import { propertyFiltersSchema } from "./property";

export const preferenceProvincesSchema = z
  .object({
    limit: z.number().int().min(1).max(50).default(50),
    cursor: propertyFiltersSchema.shape.province,
  })
  .strict();

export type PreferenceProvincesInput = z.input<
  typeof preferenceProvincesSchema
>;
export type PreferenceProvincesParams = z.output<
  typeof preferenceProvincesSchema
>;

/** A full replacement: reject unknown fields rather than silently clearing a misspelled one. */
export const setPreferenceSchema = propertyFiltersSchema
  .pick({
    listingType: true,
    propertyTypes: true,
    minPriceCents: true,
    maxPriceCents: true,
    minBedrooms: true,
    minAreaM2: true,
    city: true,
    province: true,
  })
  .strict()
  .refine(
    ({ minPriceCents, maxPriceCents }) =>
      minPriceCents === undefined ||
      maxPriceCents === undefined ||
      minPriceCents <= maxPriceCents,
    {
      path: ["maxPriceCents"],
      message: "Maximum price must be at least the minimum price.",
    },
  );

export type SetPreferenceInput = z.input<typeof setPreferenceSchema>;
