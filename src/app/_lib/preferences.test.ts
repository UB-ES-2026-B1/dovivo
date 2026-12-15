import { describe, expect, it } from "vitest";

import { setPreferenceSchema } from "~/lib/validators/preference";
import { DB_INT_MAX } from "~/lib/validators/property";

import {
  defaultFiltersFor,
  describeFilters,
  hasPreferences,
  readPreferenceForm,
  toPreferenceFormValues,
} from "./preferences";

function formOf(fields: Record<string, string | string[]>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of [value].flat()) form.append(name, item);
  }
  return form;
}

const full = {
  listingType: "RENT",
  propertyTypes: ["APARTMENT", "HOUSE"],
  minPriceCents: 50_000,
  maxPriceCents: 90_000,
  minBedrooms: 2,
  minAreaM2: 60,
  city: "Girona",
  province: "Girona",
} as const;
const saved = setPreferenceSchema.parse(full);

describe("readPreferenceForm", () => {
  it("reads every field and sends the prices in cents", () => {
    const { input } = readPreferenceForm(
      formOf({
        listingType: "RENT",
        propertyTypes: ["APARTMENT", "HOUSE"],
        minPrice: "500",
        maxPrice: "900",
        minBedrooms: "2",
        minAreaM2: "60",
        city: " Girona ",
        province: "Girona",
      }),
    );
    expect(input).toEqual(full);
  });

  it("an empty form clears everything", () => {
    const { input } = readPreferenceForm(new FormData());
    expect(input).toEqual({ propertyTypes: [] });
    expect(hasPreferences(input!)).toBe(false);
  });

  it("doesn't save a minimum of 0, which is the same as no minimum", () => {
    const { input } = readPreferenceForm(
      formOf({ minPrice: "0", minBedrooms: "0", minAreaM2: "0" }),
    );
    expect(hasPreferences(input!)).toBe(false);
  });

  it("puts the error of a minimum above the maximum on the maximum price", () => {
    const { input, values, fieldErrors } = readPreferenceForm(
      formOf({ minPrice: "900", maxPrice: "500" }),
    );
    expect(input).toBeUndefined();
    expect(Object.keys(fieldErrors!)).toEqual(["maxPrice"]);
    expect(values).toMatchObject({ minPrice: "900", maxPrice: "500" });
  });

  it.each([
    ["minPrice", "-5"],
    ["maxPrice", "12,5"],
    ["minBedrooms", "two"],
    ["minAreaM2", String(DB_INT_MAX + 1)],
    ["city", "."],
    ["listingType", "SWAP"],
    ["propertyTypes", "CASTLE"],
  ])("refuses %s = %s with an error on that field", (field, value) => {
    const { input, fieldErrors } = readPreferenceForm(
      formOf({ [field]: value }),
    );
    expect(input).toBeUndefined();
    expect(Object.keys(fieldErrors!)).toEqual([field]);
  });

  it("reads the saved preferences back unchanged from the prefilled form", () => {
    const { input } = readPreferenceForm(formOf(toPreferenceFormValues(saved)));
    expect(input).toEqual(full);
  });

  it("keeps cents in the description and when changing only the city", () => {
    const limits = { minPriceCents: 90_051, maxPriceCents: DB_INT_MAX };
    const form = formOf(toPreferenceFormValues(limits));
    form.set("city", "Vic");
    expect(readPreferenceForm(form).input).toMatchObject({
      ...limits,
      city: "Vic",
    });
    expect(describeFilters(limits)[0]).toContain("900,51");
  });
});

describe("defaultFiltersFor", () => {
  it("applies everything on the home page", () => {
    expect(defaultFiltersFor(undefined, saved)).toEqual(full);
  });

  it("leaves the operation to /rent and /buy", () => {
    const onRent = defaultFiltersFor("RENT", saved);
    expect(onRent).not.toHaveProperty("listingType");
    expect({ listingType: "RENT", ...onRent }).toEqual(full);
  });

  it("drops the prices on the page of the other operation", () => {
    expect(defaultFiltersFor("SALE", saved)).toEqual({
      propertyTypes: ["APARTMENT", "HOUSE"],
      minBedrooms: 2,
      minAreaM2: 60,
      city: "Girona",
      province: "Girona",
    });
  });

  it("keeps the prices when no operation was chosen", () => {
    expect(defaultFiltersFor("SALE", { maxPriceCents: 100 })).toEqual({
      maxPriceCents: 100,
    });
  });

  it("is empty without preferences or when none applies to the page", () => {
    const nothing = { propertyTypes: [], city: undefined };
    expect(defaultFiltersFor(undefined, nothing)).toEqual({});
    expect(defaultFiltersFor("RENT", { listingType: "RENT" })).toEqual({});
  });
});

describe("describeFilters", () => {
  it("describes every filter", () => {
    const parts = describeFilters(saved).map((part) =>
      part.replace(/\s/g, " "),
    );
    expect(parts).toEqual([
      "For rent",
      "Apartment or House",
      "500 € to 900 €",
      "2+ bedrooms",
      "60+ m²",
      "Girona",
      "Girona (province)",
    ]);
  });

  it("describes the filters only a search has (US-16)", () => {
    expect(
      describeFilters({
        propertyType: "STUDIO",
        propertyTypes: ["HOUSE"],
        minBathrooms: 2,
        maxAreaM2: 90,
        hasParking: true,
        neighborhood: "Gràcia",
      }),
    ).toEqual([
      "Studio",
      "2+ bathrooms",
      "Up to 90 m²",
      "With parking",
      "Gràcia",
    ]);
  });

  it("describes a single price limit and nothing else", () => {
    expect(describeFilters({ maxPriceCents: 90_000 })[0]).toMatch(/^Up to 900/);
    expect(describeFilters({ minPriceCents: 90_000 })[0]).toMatch(/^From 900/);
    expect(describeFilters({ propertyTypes: [] })).toEqual([]);
  });
});
