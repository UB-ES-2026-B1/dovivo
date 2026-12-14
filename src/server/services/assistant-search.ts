import { z } from "zod";

import { formatPrice } from "~/lib/format";
import {
  listingTypeSchema,
  propertyFiltersSchema,
  propertySortSchema,
  propertyTypeSchema,
} from "~/lib/validators/property";
import { type AssistantTool } from "./assistant-provider";
import { type PropertyCard } from "./property-card";
import { listPropertyCards, type PropertyListDb } from "./property-list";

/** Listings the assistant shows per search: a couple of options, not a results page. */
export const ASSISTANT_SEARCH_LIMIT = 2;

const count = z.number().int().nonnegative();
const euros = z.number().nonnegative();

/**
 * What the model may send. Prices in euros, as people say them ("under 800 €"): turned into cents
 * here, so the model never does that conversion. Everything else is `property.list`'s filters.
 */
const searchInputSchema = z
  .object({
    listingType: listingTypeSchema.optional(),
    propertyType: propertyTypeSchema.optional(),
    city: z.string().optional(),
    neighborhood: z.string().optional(),
    minPriceEuros: euros.optional(),
    maxPriceEuros: euros.optional(),
    minBedrooms: count.optional(),
    minBathrooms: count.optional(),
    minAreaM2: count.optional(),
    maxAreaM2: count.optional(),
    hasParking: z.boolean().optional(),
    sort: propertySortSchema.default("PRICE_ASC"),
  })
  .strict();

const toCents = (value: number | undefined) =>
  value === undefined ? undefined : Math.round(value * 100);

/** Returned to the model, so it can fix the input and try again. */
const invalid = (error: z.ZodError) => ({
  content: `Invalid filters: ${error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ")}`,
  isError: true,
});

const description = `Search the published listings on dovivo. Returns at most ${ASSISTANT_SEARCH_LIMIT} listings and how many match in total. Only set the filters the user asked for. Prices are in euros; for rent, the monthly price. Sort defaults to PRICE_ASC (cheapest first).`;

const inputSchema: AssistantTool["inputSchema"] = {
  type: "object",
  additionalProperties: false,
  properties: {
    listingType: {
      type: "string",
      enum: listingTypeSchema.options,
      description: "SALE to buy, RENT to rent.",
    },
    propertyType: { type: "string", enum: propertyTypeSchema.options },
    city: { type: "string" },
    neighborhood: { type: "string" },
    minPriceEuros: { type: "number", minimum: 0 },
    maxPriceEuros: { type: "number", minimum: 0 },
    minBedrooms: { type: "integer", minimum: 0 },
    minBathrooms: { type: "integer", minimum: 0 },
    minAreaM2: { type: "integer", minimum: 0 },
    maxAreaM2: { type: "integer", minimum: 0 },
    hasParking: {
      type: "boolean",
      description: "true only if the user wants parking.",
    },
    sort: {
      type: "string",
      enum: propertySortSchema.options,
      description:
        "PRICE_ASC cheapest first, PRICE_DESC most expensive, NEWEST, AREA_DESC biggest.",
    },
  },
};

/**
 * `search_listings` for the assistant (US-24.B2, option D of contract §9). The model only proposes
 * filters: they are validated here and the search is `property.list`'s own query, so only
 * published listings come back. The listings shown to the user are the ones found here
 * (`found()`), never the model's text, so it can't make up a listing.
 */
export function createSearchListingsTool(db: PropertyListDb) {
  let found: PropertyCard[] = [];

  const tool: AssistantTool = {
    name: "search_listings",
    description,
    inputSchema,
    async run(input) {
      const parsed = searchInputSchema.safeParse(input ?? {});
      if (!parsed.success) return invalid(parsed.error);
      const { minPriceEuros, maxPriceEuros, ...rest } = parsed.data;
      // The same schema as `property.list`: trims and checks the location, caps the numbers.
      const filters = propertyFiltersSchema.safeParse({
        ...rest,
        minPriceCents: toCents(minPriceEuros),
        maxPriceCents: toCents(maxPriceEuros),
        limit: ASSISTANT_SEARCH_LIMIT,
      });
      if (!filters.success) return invalid(filters.error);

      const page = await listPropertyCards(db, filters.data);
      found = page.items;
      return {
        content: JSON.stringify({
          total: page.total ?? page.items.length,
          listings: page.items.map((card) => ({
            title: card.title,
            listingType: card.listingType,
            propertyType: card.propertyType,
            price: formatPrice(card.priceCents, {
              currency: card.currency,
              listingType: card.listingType,
            }),
            location: [card.neighborhood, card.city].filter(Boolean).join(", "),
            bedrooms: card.bedrooms,
            areaM2: card.areaM2,
          })),
        }),
      };
    },
  };

  return { tool, found: () => found };
}
