import { describe, expect, it } from "vitest";

import { parseSearchParams } from "~/app/_lib/search-filters";
import {
  DB_INT_MAX,
  savedSearchFiltersSchema,
  type SavedSearchFilters,
} from "~/lib/validators/property";

import {
  hasFilters,
  nextPageHref,
  openSearchHref,
  readPageCursor,
  readSavedSearchForm,
  readSearchName,
  readSearchToSave,
  saveSearchHref,
  suggestedName,
  toSavedSearchFormValues,
} from "./saved-searches";

const full: SavedSearchFilters = {
  listingType: "RENT",
  propertyTypes: ["APARTMENT", "HOUSE"],
  minPriceCents: 50_000,
  maxPriceCents: 90_000,
  minBedrooms: 2,
  minBathrooms: 1,
  minAreaM2: 60,
  maxAreaM2: 120,
  hasParking: true,
  neighborhood: "Gràcia",
  city: "L'Hospitalet & més",
  province: "Barcelona",
};

const paramsOf = (href: string) =>
  Object.fromEntries(new URL(href, "http://x").searchParams);

function formOf(fields: Record<string, string | string[]>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of [value].flat()) form.append(name, item);
  }
  return form;
}

describe("search in the URL", () => {
  it.each([
    ["every filter", full],
    ["one type", { propertyType: "ROOM" }],
    ["only the operation", { listingType: "SALE" }],
    ["a price capped at the maximum", { minPriceCents: DB_INT_MAX }],
  ] as [string, SavedSearchFilters][])(
    "saves the same filters that were on screen: %s",
    (_, filters) => {
      const read = readSearchToSave(paramsOf(saveSearchHref(filters)));
      expect(read).toEqual(filters);
      expect(savedSearchFiltersSchema.safeParse(read).success).toBe(true);
    },
  );

  it("leaves out the order, the page and what isn't valid", () => {
    expect(
      readSearchToSave({
        sort: "price-asc",
        all: "1",
        cursor: "x",
        operation: "swap",
        minPrice: "-1",
        city: "Reus",
      }),
    ).toEqual({ city: "Reus" });
  });

  it("opens the listing of its operation with the original filters", () => {
    const href = openSearchHref(full);
    expect(href).toMatch(/^\/rent\?/);
    const { filters } = parseSearchParams(paramsOf(href));
    expect({ listingType: "RENT", ...filters }).toEqual(full);
    expect(openSearchHref({ city: "Vic" })).toBe("/?city=Vic");
  });

  it("doesn't offer a search for zero minima, even when sorted", () => {
    const { filters } = parseSearchParams({ bedrooms: "0", sort: "price-asc" });
    expect(hasFilters(filters)).toBe(false);
    expect(hasFilters({ maxAreaM2: 0 })).toBe(true);
    expect(readSearchToSave({ minPrice: "0", maxPrice: "0" })).toEqual({
      maxPriceCents: 0,
    });
  });

  it.each([
    { minPriceCents: 29, maxPriceCents: 90_001 },
    { minPriceCents: 90_050, maxPriceCents: DB_INT_MAX },
  ])("keeps exact prices when opening and saving %o", (filters) => {
    expect(
      parseSearchParams(paramsOf(openSearchHref(filters))).filters,
    ).toEqual(filters);
    expect(readSearchToSave(paramsOf(saveSearchHref(filters)))).toEqual(
      filters,
    );
  });

  it("doesn't let the preferences into a search without other filters", () => {
    expect(openSearchHref({ listingType: "SALE" })).toBe("/buy?all=1");
    expect(openSearchHref({})).toBe("/?all=1");
  });
});

describe("pages of the list", () => {
  it("reads back the cursor it writes", () => {
    const cursor = {
      createdAt: new Date("2026-12-15T10:00:00.123Z"),
      id: "c1_x",
    };
    expect(readPageCursor(paramsOf(nextPageHref(cursor)).after)).toEqual(
      cursor,
    );
  });

  it.each([
    undefined,
    "",
    "x",
    "nodate_id",
    "2026-12-15T10:00:00.000Z_",
    ["a"],
  ])("is the first page for %s", (after) =>
    expect(readPageCursor(after)).toBeUndefined(),
  );
});

describe("names", () => {
  it("needs between 1 and 100 characters", () => {
    expect(readSearchName(formOf({ name: "  Reus " }))).toEqual({
      name: "Reus",
    });
    expect(readSearchName(formOf({ name: "  " })).error).toHaveLength(1);
    expect(
      readSearchName(formOf({ name: "a".repeat(101) })).error,
    ).toHaveLength(1);
  });

  it("suggests one that always fits", () => {
    expect(suggestedName(["For rent", "Up to 900 €"])).toBe(
      "For rent, Up to 900 €",
    );
    expect(suggestedName(["a".repeat(300)])).toHaveLength(100);
  });
});

describe("readSavedSearchForm", () => {
  const formFrom = (filters: SavedSearchFilters | null) => {
    const { alertsEnabled, hasParking, ...text } = toSavedSearchFormValues({
      name: "Mine",
      alertsEnabled: true,
      filters,
    });
    return formOf({
      ...text,
      ...(alertsEnabled ? { alertsEnabled: "on" } : {}),
      ...(hasParking ? { hasParking: "on" } : {}),
    });
  };

  it("reads the saved search back unchanged from the prefilled form", () => {
    expect(readSavedSearchForm(formFrom(full)).input).toEqual({
      name: "Mine",
      filters: full,
      alertsEnabled: true,
    });
  });

  it("keeps a single type", () => {
    const { input } = readSavedSearchForm(formFrom({ propertyType: "ROOM" }));
    expect(input?.filters).toEqual({ propertyTypes: ["ROOM"] });
  });

  it("keeps the original cents when only the name changes", () => {
    const filters = { minPriceCents: 29, maxPriceCents: 90_051 };
    const form = formFrom(filters);
    form.set("name", "Renamed");
    expect(readSavedSearchForm(form).input?.filters).toEqual(filters);
  });

  it("doesn't turn an invalid search into one for every home", () => {
    const { input, fieldErrors } = readSavedSearchForm(formFrom(null));
    expect(input).toBeUndefined();
    expect(Object.keys(fieldErrors!)).toEqual(["filters"]);
    expect(
      readSavedSearchForm(formOf({ name: "x", minBathrooms: "0" })).input,
    ).toBeUndefined();
  });

  it.each([
    [{ name: "" }, "name"],
    [{ minPrice: "900", maxPrice: "500" }, "maxPrice"],
    [{ minAreaM2: "90", maxAreaM2: "50" }, "maxAreaM2"],
    [{ minBathrooms: "two" }, "minBathrooms"],
    [{ maxAreaM2: "-1" }, "maxAreaM2"],
    [{ neighborhood: "." }, "neighborhood"],
  ])("refuses %o with an error on %s", (fields, field) => {
    const { input, fieldErrors } = readSavedSearchForm(
      formOf({ name: "x", city: "Reus", ...fields }),
    );
    expect(input).toBeUndefined();
    expect(Object.keys(fieldErrors!)).toEqual([field]);
  });
});
