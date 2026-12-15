import { z } from "zod";

import { normalizeSearchText } from "~/lib/search-text";

/**
 * Shared zod schemas for properties. Used by the tRPC router (server-side validation) and can be
 * reused by frontend forms (e.g. with react-hook-form's zodResolver) so both sides stay in sync.
 *
 * Keep the enum values aligned with `prisma/schema.prisma`.
 */
export const listingTypeSchema = z.enum(["SALE", "RENT"]);
export const propertySortSchema = z.enum([
  "NEWEST",
  "PRICE_ASC",
  "PRICE_DESC",
  "AREA_DESC",
]);
export type PropertySort = z.infer<typeof propertySortSchema>;

export const propertyTypeSchema = z.enum([
  "APARTMENT",
  "HOUSE",
  "STUDIO",
  "ROOM",
  "OFFICE",
  "LAND",
  "OTHER",
]);

/** Identifies one listing (detail page, publish...). Ids are cuids, so 50 chars is plenty. */
export const propertyIdSchema = z.object({
  id: z.string().trim().min(1).max(50),
});

export const settableListingStatusSchema = z.enum([
  "PUBLISHED",
  "RESERVED",
  "CLOSED",
]);
export const setPropertyStatusSchema = propertyIdSchema.extend({
  status: settableListingStatusSchema,
});
export type SetPropertyStatusInput = z.infer<typeof setPropertyStatusSchema>;
export type SettableListingStatus = z.infer<typeof settableListingStatusSchema>;

/**
 * Which statuses a listing can come from to reach each target with `property.setStatus` (US-20).
 * The target itself is left out, so asking for the current status changes nothing. Drafts are
 * published with `property.publish`, never here.
 */
export const listingStatusSources: Record<
  SettableListingStatus,
  readonly SettableListingStatus[]
> = {
  PUBLISHED: ["RESERVED", "CLOSED"],
  RESERVED: ["PUBLISHED"],
  CLOSED: ["PUBLISHED", "RESERVED"],
};

/** The statuses the owner can move a listing to from `current`, e.g. to show only those buttons. */
export function nextListingStatuses(
  current: SettableListingStatus | "DRAFT",
): SettableListingStatus[] {
  return settableListingStatusSchema.options.filter((target) =>
    listingStatusSources[target].some((source) => source === current),
  );
}

/** Largest value of a Postgres `integer` column. Bigger numbers would fail in the database. */
export const DB_INT_MAX = 2_147_483_647;

/**
 * Location text (city, neighbourhood) that is still something once normalised for search: `"."`
 * or `"·"` would become `""`, so a filter would match nothing useful and a listing could never be
 * found by it.
 */
const searchableText = (schema: z.ZodString) =>
  schema.refine((value) => normalizeSearchText(value) !== "", {
    message: "Must contain letters or numbers",
  });

/** Integer that fits an `Int` column; `.positive()` / `.nonnegative()` are added per field. */
const dbIntSchema = z.number().int().max(DB_INT_MAX);

// SORT:id:key. The key is an ISO timestamp, an integer, or "null".
const cursorPattern = /^([^:]+):([\w-]{1,50}):(.+)$/;
const cursorTimestamp = z.string().datetime({ precision: 3 });
const legacyCuid = /^c[a-z0-9]{24}$/;
const propertyCursorSchema = z
  .string()
  .max(100)
  .transform((token, ctx) => {
    if (legacyCuid.test(token)) {
      return { sort: "NEWEST" as const, id: token, key: undefined };
    }
    const [, prefix, id, key] = cursorPattern.exec(token) ?? [];
    const sort = propertySortSchema.options.find((option) => option === prefix);
    if (sort && id && key) {
      if (sort === "NEWEST") {
        if (key === "null") return { sort, id, key: null };
        if (cursorTimestamp.safeParse(key).success)
          return { sort, id, key: new Date(key) };
      } else {
        if (sort === "AREA_DESC" && key === "null")
          return { sort, id, key: null };
        const value = Number(key);
        if (
          /^-?\d+$/.test(key) &&
          value >= -DB_INT_MAX - 1 &&
          value <= DB_INT_MAX
        ) {
          return { sort, id, key: value };
        }
      }
    }
    ctx.addIssue({ code: "custom", message: "Invalid listing cursor." });
    return z.NEVER;
  });

export const propertyFiltersSchema = z.object({
  listingType: listingTypeSchema.optional(),
  propertyType: propertyTypeSchema.optional(),
  propertyTypes: z
    .array(propertyTypeSchema)
    .max(propertyTypeSchema.options.length)
    .refine((types) => new Set(types).size === types.length, {
      message: "Choose each property type only once.",
    })
    .optional(),
  // City and neighbourhood match ignoring case and accents ("sant marti" finds "Sant Martí").
  city: searchableText(z.string().trim().min(1).max(100)).optional(),
  // Province uses case-insensitive equality (PostgreSQL ILIKE), so reject pattern characters.
  province: z
    .string()
    .trim()
    .max(100)
    .regex(/[\p{L}\p{N}]/u, "Must contain letters or numbers")
    .regex(/^[^%_\\]+$/, "Enter a province name.")
    .optional(),
  neighborhood: searchableText(z.string().trim().min(1).max(100)).optional(),
  // Compared against `Int` columns: a bigger number would make Postgres fail with a 500.
  minPriceCents: dbIntSchema.nonnegative().optional(),
  maxPriceCents: dbIntSchema.nonnegative().optional(),
  minBedrooms: dbIntSchema.nonnegative().optional(),
  minBathrooms: dbIntSchema.nonnegative().optional(),
  minAreaM2: dbIntSchema.nonnegative().optional(),
  maxAreaM2: dbIntSchema.nonnegative().optional(),
  // Only `true` filters (with parking); `false` means "don't care", as an unticked checkbox.
  hasParking: z.boolean().optional(),
  sort: propertySortSchema.default("NEWEST"),
  limit: z.number().int().min(1).max(50).default(20),
  cursor: propertyCursorSchema.optional(),
});

/** Saved searches describe which listings match, independent of how they are displayed. */
export const savedSearchFiltersSchema = propertyFiltersSchema.omit({
  sort: true,
  limit: true,
  cursor: true,
});

/**
 * Optional free text. Forms send `""` for an empty field, which is stored as `null` instead of an
 * empty string. `null` (not `undefined`) so the same schema can clear the column when editing:
 * for Prisma `undefined` means "leave it unchanged".
 */
const optionalTextSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();

/**
 * Spanish postal code (listings are in Spain, `Property.country` defaults to "ES"): 5 digits, the
 * first two being the province (01-52).
 */
const POSTAL_CODE_PATTERN = /^(0[1-9]|[1-4]\d|5[0-2])\d{3}$/;

/**
 * Stored without spaces ("08 012" → "08012"). The length is only capped loosely before removing
 * them, so a code typed with spaces gets the postal code error instead of a generic length one.
 * Empty clears it to `null`, as in `optionalTextSchema`.
 */
const postalCodeSchema = z
  .string()
  .max(20)
  .transform((code) => code.replace(/\s/g, ""))
  .refine((code) => code === "" || POSTAL_CODE_PATTERN.test(code), {
    message: "Invalid postal code (5 digits, starting with 01-52)",
  })
  .transform((code) => (code === "" ? null : code))
  .nullable()
  .optional();

/**
 * Publish flow (US-17). Required: title, description, operation, type, price, address, city and
 * province. Owner, status and dates are not here: the owner comes from the session and the listing
 * starts as DRAFT until `property.publish`. Unknown keys are stripped by zod.
 */
export const createPropertySchema = z.object({
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(20).max(5000),
  listingType: listingTypeSchema,
  propertyType: propertyTypeSchema,
  // > 0 as in the backend contract; ~21 M€ is the most an Int can hold.
  priceCents: dbIntSchema.positive(),
  // Optional because they don't apply to every type (land, offices...).
  bedrooms: dbIntSchema.nonnegative().optional(),
  bathrooms: dbIntSchema.nonnegative().optional(),
  areaM2: dbIntSchema.positive().optional(),
  floor: optionalTextSchema(20),
  address: z.string().trim().min(3).max(200),
  neighborhood: optionalTextSchema(100),
  city: searchableText(z.string().trim().min(2).max(100)),
  province: z.string().trim().min(2).max(100),
  postalCode: postalCodeSchema,
  hasElevator: z.boolean().optional(),
  hasParking: z.boolean().optional(),
  isFurnished: z.boolean().optional(),
});

/**
 * Edit a listing (US-19). The same fields and rules as publishing (US-17) plus the `id`, and it
 * replaces the whole listing, as the edit form sends every field: an optional field left out is
 * cleared (`null`, or `false` for the checkboxes), not kept. Status, owner and dates can't be
 * changed here.
 */
export const updatePropertySchema =
  propertyIdSchema.merge(createPropertySchema);

export type PropertyIdInput = z.infer<typeof propertyIdSchema>;
export type PropertyFilters = z.input<typeof propertyFiltersSchema>;
export type ParsedPropertyFilters = z.output<typeof propertyFiltersSchema>;
export type SavedSearchFilters = z.infer<typeof savedSearchFiltersSchema>;
/** What the form sends (before the transforms), e.g. for react-hook-form with `zodResolver`. */
export type CreatePropertyInput = z.input<typeof createPropertySchema>;
export type UpdatePropertyInput = z.input<typeof updatePropertySchema>;
