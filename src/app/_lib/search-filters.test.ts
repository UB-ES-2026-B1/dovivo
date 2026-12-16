import { describe, expect, it } from "vitest";

import { DB_INT_MAX, propertyFiltersSchema } from "~/lib/validators/property";

import {
  clearFiltersHref,
  DEFAULT_SORT,
  filtersQuery,
  hasSearchFilters,
  NO_SEARCH_RESULTS_MESSAGE,
  parseSearchParams,
  receivedQuery,
  resultsCountLabel,
  searchQuery,
  SORT_LABELS,
  sortParam,
} from "./search-filters";

describe("parseSearchParams", () => {
  it("reads every filter from the URL and sends prices in cents", () => {
    const { values, filters } = parseSearchParams({
      city: "Barcelona",
      neighborhood: "Gràcia",
      type: "apartment",
      minPrice: "100000",
      maxPrice: "300000",
      bedrooms: "2",
      bathrooms: "1",
      minArea: "60",
      maxArea: "120",
      parking: "1",
    });

    expect(filters).toEqual({
      city: "Barcelona",
      neighborhood: "Gràcia",
      propertyType: "APARTMENT",
      minPriceCents: 10_000_000,
      maxPriceCents: 30_000_000,
      minBedrooms: 2,
      minBathrooms: 1,
      minAreaM2: 60,
      maxAreaM2: 120,
      hasParking: true,
    });
    expect(values).toMatchObject({ type: "APARTMENT", minPrice: "100000" });
  });

  it("returns no filters for an empty URL", () => {
    const { values, filters } = parseSearchParams({});
    expect(filters).toEqual({});
    expect(values).toEqual({
      city: "",
      neighborhood: "",
      province: "",
      type: "",
      minPrice: "",
      maxPrice: "",
      bedrooms: "",
      bathrooms: "",
      minArea: "",
      maxArea: "",
      parking: false,
      sort: "NEWEST",
      showAll: false,
    });
  });

  it("drops values the API would reject instead of breaking the page", () => {
    const { filters } = parseSearchParams({
      minPrice: "-5",
      maxPrice: "1e5",
      bedrooms: "2.5",
      bathrooms: "abc",
      minArea: "1".repeat(16),
      maxArea: "",
      type: "castle",
      city: ".",
      neighborhood: "·",
    });
    expect(filters).toEqual({});
  });

  it("caps numbers that don't fit the database, so a huge minimum finds nothing", () => {
    const { values, filters } = parseSearchParams({
      minPrice: "999999999",
      maxArea: "99999999999",
    });
    expect(filters).toEqual({
      minPriceCents: DB_INT_MAX,
      maxAreaM2: DB_INT_MAX,
    });
    // The form and the shared link keep what the user typed.
    expect(values).toMatchObject({
      minPrice: "999999999",
      maxArea: "99999999999",
    });
    expect(propertyFiltersSchema.safeParse(filters).success).toBe(true);
  });

  it("sends the largest price that fits in cents as it is", () => {
    expect(parseSearchParams({ minPrice: "21474836" }).filters).toEqual({
      minPriceCents: 2_147_483_600,
    });
  });

  it("removes leading zeros", () => {
    expect(parseSearchParams({ bedrooms: "007" }).values.bedrooms).toBe("7");
  });

  it("keeps text with symbols as long as it has letters (the API escapes it)", () => {
    expect(
      parseSearchParams({ city: `"><script>alert(1)</script>` }).filters,
    ).toEqual({ city: `"><script>alert(1)</script>` });
    expect(parseSearchParams({ city: "😀" }).filters).toEqual({ city: "😀" });
    expect(parseSearchParams({ city: "a".repeat(101) }).filters).toEqual({});
  });

  it("trims values and takes the first one when a key is repeated", () => {
    expect(
      parseSearchParams({ city: ["  Girona ", "Lleida"], bedrooms: " 3 " })
        .filters,
    ).toEqual({ city: "Girona", minBedrooms: 3 });
  });

  it("keeps 0 as a real minimum and ignores an unticked parking box", () => {
    expect(parseSearchParams({ minPrice: "0", parking: "0" }).filters).toEqual({
      minPriceCents: 0,
    });
  });

  it("only produces filters that property.list accepts", () => {
    const { filters } = parseSearchParams({
      city: "Sant Martí",
      minPrice: "21474836",
      bedrooms: "2147483647",
      type: "HOUSE",
      parking: "true",
    });
    expect(propertyFiltersSchema.safeParse(filters).success).toBe(true);
  });
});

describe("sort in the URL (US-11.F1)", () => {
  it.each([
    ["price-asc", "PRICE_ASC"],
    ["price-desc", "PRICE_DESC"],
    ["area-desc", "AREA_DESC"],
  ] as const)("reads ?sort=%s and sends %s", (param, sort) => {
    const { values, filters } = parseSearchParams({ sort: param });
    expect(values.sort).toBe(sort);
    expect(filters).toEqual({ sort });
  });

  it("leaves the default order out of the filters, so the query key doesn't change", () => {
    expect(parseSearchParams({}).filters).toEqual({});
    expect(parseSearchParams({ sort: "newest" }).filters).toEqual({});
  });

  it.each(["cheapest", "", "price", "price-asc-x", "PRICE__ASC"])(
    "falls back to the default order for an unknown ?sort=%s instead of a BAD_REQUEST",
    (param) => {
      const { values, filters } = parseSearchParams({ sort: param });
      expect(values.sort).toBe(DEFAULT_SORT);
      expect(filters.sort).toBeUndefined();
    },
  );

  it("accepts the API spelling and other case, and the clean URL uses the short one", () => {
    const { values } = parseSearchParams({ sort: "PRICE_ASC" });
    expect(values.sort).toBe("PRICE_ASC");
    expect(searchQuery(values)).toBe("sort=price-asc");
    expect(parseSearchParams({ sort: " Area-Desc " }).values.sort).toBe(
      "AREA_DESC",
    );
  });

  it("writes the order last and leaves out the default one", () => {
    const { values } = parseSearchParams({
      sort: "price-desc",
      city: "Reus",
      parking: "1",
    });
    expect(searchQuery(values)).toBe("city=Reus&parking=1&sort=price-desc");
    expect(searchQuery({ ...values, sort: "NEWEST" })).toBe(
      "city=Reus&parking=1",
    );
  });

  it("keeps the order with every filter and with the API (shareable URL)", () => {
    const original = parseSearchParams({
      city: "Sant Martí",
      neighborhood: "Gràcia",
      type: "house",
      minPrice: "1000",
      maxPrice: "300000",
      bedrooms: "2",
      bathrooms: "1",
      minArea: "50",
      maxArea: "200",
      parking: "1",
      sort: "area-desc",
    });
    const shared = Object.fromEntries(
      new URLSearchParams(searchQuery(original.values)),
    );
    expect(parseSearchParams(shared)).toEqual(original);
    expect(propertyFiltersSchema.safeParse(original.filters).success).toBe(
      true,
    );
    expect(original.filters.sort).toBe("AREA_DESC");
  });

  it("the form without JavaScript (sort=newest and empty fields) goes to the clean URL", () => {
    const raw = { city: "", sort: "newest" };
    expect(searchQuery(parseSearchParams(raw).values)).toBe("");
    expect(receivedQuery(raw)).not.toBe("");
  });

  it("filtersQuery is the same query without the order", () => {
    const { values } = parseSearchParams({ city: "Vic", sort: "price-asc" });
    expect(filtersQuery(values)).toBe("city=Vic");
    expect(filtersQuery(parseSearchParams({ sort: "price-asc" }).values)).toBe(
      "",
    );
  });

  it("sortParam writes every order of the API in lower case with a dash", () => {
    expect(
      propertyFiltersSchema.shape.sort.removeDefault().options.map(sortParam),
    ).toEqual(["newest", "price-asc", "price-desc", "area-desc"]);
  });

  it("has a label for every order, newest first", () => {
    expect(Object.keys(SORT_LABELS)).toEqual([
      "NEWEST",
      "PRICE_ASC",
      "PRICE_DESC",
      "AREA_DESC",
    ]);
  });
});

describe("several types and province in the URL (US-16)", () => {
  it("reads them, without repeats and in a fixed order, and writes them back", () => {
    const { values, filters } = parseSearchParams({
      type: "house,APARTMENT,house,castle",
      province: "Girona",
    });
    expect(filters).toEqual({
      propertyTypes: ["APARTMENT", "HOUSE"],
      province: "Girona",
    });
    const query = searchQuery(values);
    expect(query).toBe("province=Girona&type=apartment%2Chouse");
    const again = Object.fromEntries(new URLSearchParams(query));
    expect(parseSearchParams(again).filters).toEqual(filters);
    expect(receivedQuery(again)).toBe(query);
  });

  it("drops a province the API refuses", () => {
    for (const province of ["%", "a_b", "."]) {
      expect(parseSearchParams({ province }).filters).toEqual({});
    }
  });
});

describe("all=1 in the URL (US-15)", () => {
  it("is a clean URL on its own and with an order", () => {
    for (const raw of [{ all: "1" }, { all: "1", sort: "price-asc" }]) {
      const { values, filters } = parseSearchParams(raw);
      expect(values.showAll).toBe(true);
      expect(filters).not.toHaveProperty("all");
      expect(searchQuery(values)).toBe(receivedQuery(raw));
    }
  });

  it("is left out when there are filters: a search never uses the preferences", () => {
    const { values } = parseSearchParams({ city: "Vic", all: "1" });
    expect(searchQuery(values)).toBe("city=Vic");
  });

  it("is not a filter", () => {
    expect(filtersQuery(parseSearchParams({ all: "1" }).values)).toBe("");
  });

  it("is in the clear link only when asked for", () => {
    expect(clearFiltersHref("/buy", "PRICE_ASC", true)).toBe(
      "/buy?all=1&sort=price-asc",
    );
    expect(clearFiltersHref("/", undefined, true)).toBe("/?all=1");
  });
});

describe("clearFiltersHref", () => {
  it("clears the filters but keeps the order", () => {
    expect(clearFiltersHref("/rent", "PRICE_ASC")).toBe("/rent?sort=price-asc");
  });

  it("is the bare page with the default order", () => {
    expect(clearFiltersHref("/buy", "NEWEST")).toBe("/buy");
    expect(clearFiltersHref("/", undefined)).toBe("/");
  });
});

describe("searchQuery", () => {
  it("writes the filters in a fixed order and skips the empty ones", () => {
    const { values } = parseSearchParams({
      parking: "on",
      maxPrice: "300000",
      type: "HOUSE",
      city: "Sant Martí",
    });
    expect(searchQuery(values)).toBe(
      "city=Sant+Mart%C3%AD&type=house&maxPrice=300000&parking=1",
    );
  });

  it("is empty without filters", () => {
    expect(searchQuery(parseSearchParams({}).values)).toBe("");
  });

  it("opens the same search again from the link (shareable URL)", () => {
    const original = parseSearchParams({
      neighborhood: "Paral·lel",
      minArea: "50",
      bedrooms: "3",
    });
    const shared = Object.fromEntries(
      new URLSearchParams(searchQuery(original.values)),
    );
    expect(parseSearchParams(shared)).toEqual(original);
  });
});

describe("receivedQuery", () => {
  it("matches searchQuery for a clean URL, so it isn't redirected", () => {
    const raw = { city: "Sant Martí", type: "house", parking: "1" };
    expect(receivedQuery(raw)).toBe(searchQuery(parseSearchParams(raw).values));
  });

  it("differs for the URL a form sends without JavaScript", () => {
    // Every field, also the empty ones, and the type in upper case.
    const raw = {
      city: "barcelona",
      neighborhood: "",
      type: "APARTMENT",
      minPrice: "",
      parking: "1",
    };
    expect(receivedQuery(raw)).not.toBe(
      searchQuery(parseSearchParams(raw).values),
    );
    expect(searchQuery(parseSearchParams(raw).values)).toBe(
      "city=barcelona&type=apartment&parking=1",
    );
  });

  it("keeps repeated keys and is empty without parameters", () => {
    expect(receivedQuery({ city: ["Reus", "Vic"] })).toBe("city=Reus&city=Vic");
    expect(receivedQuery({})).toBe("");
  });
});

describe("hasSearchFilters", () => {
  it("is true when any filter is set", () => {
    expect(hasSearchFilters({})).toBe(false);
    expect(hasSearchFilters({ minBedrooms: 0 })).toBe(true);
    expect(hasSearchFilters({ city: "Reus" })).toBe(true);
    expect(hasSearchFilters({ province: "Girona" })).toBe(true);
    expect(hasSearchFilters({ propertyTypes: ["HOUSE"] })).toBe(true);
  });

  it("doesn't count the operation, the order or the page size", () => {
    expect(hasSearchFilters({ listingType: "RENT", limit: 20 })).toBe(false);
    expect(hasSearchFilters({ sort: "PRICE_DESC" })).toBe(false);
  });
});

describe("resultsCountLabel", () => {
  it("counts results in singular and plural", () => {
    expect(resultsCountLabel(0)).toBe("0 results");
    expect(resultsCountLabel(1)).toBe("1 result");
    expect(resultsCountLabel(1234)).toBe("1,234 results");
  });
});

describe("NO_SEARCH_RESULTS_MESSAGE", () => {
  it("suggests relaxing the filters", () => {
    expect(NO_SEARCH_RESULTS_MESSAGE).toMatch(/^No listings match/);
    expect(NO_SEARCH_RESULTS_MESSAGE).toMatch(/wider|fewer|another/);
  });
});
