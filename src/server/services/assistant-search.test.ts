import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASSISTANT_SEARCH_LIMIT,
  createSearchListingsTool,
} from "./assistant-search";
import { type PropertyCard } from "./property-card";
import { listPropertyCards, type PropertyListDb } from "./property-list";

vi.mock("./property-list", () => ({ listPropertyCards: vi.fn() }));

const db = {} as PropertyListDb;
const card = (id: string, priceCents: number): PropertyCard => ({
  id,
  title: `Flat ${id}`,
  listingType: "RENT",
  propertyType: "APARTMENT",
  priceCents,
  currency: "EUR",
  areaM2: 70,
  bedrooms: 3,
  neighborhood: "Gràcia",
  city: "Barcelona",
  province: "Barcelona",
  cover: null,
});

beforeEach(() => vi.clearAllMocks());

describe("search_listings", () => {
  it("turns euros into cents, asks for a couple of listings, cheapest first, and returns them", async () => {
    const items = [card("a", 75000), card("b", 79000)];
    vi.mocked(listPropertyCards).mockResolvedValue({
      items,
      nextCursor: "PRICE_ASC:c:80000",
      total: 7,
    });
    const search = createSearchListingsTool(db);

    const result = await search.tool.run({
      listingType: "RENT",
      city: "  Barcelona ",
      maxPriceEuros: 800,
      minBedrooms: 3,
      minBathrooms: 2,
      hasParking: true,
    });

    expect(listPropertyCards).toHaveBeenCalledWith(db, {
      listingType: "RENT",
      city: "Barcelona",
      maxPriceCents: 80000,
      minPriceCents: undefined,
      minBedrooms: 3,
      minBathrooms: 2,
      hasParking: true,
      sort: "PRICE_ASC",
      limit: ASSISTANT_SEARCH_LIMIT,
    });
    expect(result.isError).toBeUndefined();
    const content = JSON.parse(result.content) as {
      total: number;
      listings: { title: string; price: string; location: string }[];
    };
    expect(content.total).toBe(7);
    expect(content.listings).toHaveLength(2);
    expect(content.listings[0]).toMatchObject({
      title: "Flat a",
      location: "Gràcia, Barcelona",
    });
    expect(content.listings[0]!.price).toContain("750");
    // The cards shown to the user are exactly what the search found.
    expect(search.found()).toEqual(items);
  });

  it("keeps the order the model asks for and rounds prices to whole cents", async () => {
    vi.mocked(listPropertyCards).mockResolvedValue({
      items: [],
      nextCursor: undefined,
      total: 0,
    });

    await createSearchListingsTool(db).tool.run({
      sort: "NEWEST",
      minPriceEuros: 199.999,
    });

    expect(listPropertyCards).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ sort: "NEWEST", minPriceCents: 20000 }),
    );
  });

  it.each([
    ["an unknown filter", { bedrooms: 3 }],
    ["a negative price", { maxPriceEuros: -1 }],
    ["an unknown type", { propertyType: "CASTLE" }],
    ["a city without letters", { city: " · " }],
    ["a price too big for the database", { maxPriceEuros: 1e12 }],
    ["something that isn't an object", "cheap flats"],
  ])(
    "returns an error to the model for %s, without searching",
    async (_case, input) => {
      const search = createSearchListingsTool(db);

      const result = await search.tool.run(input);

      expect(result.isError).toBe(true);
      expect(result.content).toMatch(/^Invalid filters/);
      expect(listPropertyCards).not.toHaveBeenCalled();
      expect(search.found()).toEqual([]);
    },
  );

  it("shows the listings of the last search when the model searches twice", async () => {
    vi.mocked(listPropertyCards)
      .mockResolvedValueOnce({
        items: [card("a", 1)],
        nextCursor: undefined,
        total: 1,
      })
      .mockResolvedValueOnce({ items: [], nextCursor: undefined, total: 0 });
    const search = createSearchListingsTool(db);

    await search.tool.run({ city: "Girona" });
    expect(search.found()).toHaveLength(1);
    await search.tool.run({ city: "Lleida" });

    expect(search.found()).toEqual([]);
  });
});
