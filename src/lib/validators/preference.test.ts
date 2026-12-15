import { describe, expect, it } from "vitest";

import { setPreferenceSchema } from "./preference";
import { DB_INT_MAX, propertyTypeSchema } from "./property";

describe("setPreferenceSchema", () => {
  it("allows a reset and inclusive bounds, including zero", () => {
    expect(setPreferenceSchema.parse({})).toEqual({});
    const input = {
      propertyTypes: propertyTypeSchema.options,
      minPriceCents: 0,
      maxPriceCents: 0,
      minBedrooms: 0,
      minAreaM2: DB_INT_MAX,
    };
    expect(setPreferenceSchema.parse(input)).toEqual(input);
  });

  it.each([
    { listingType: "LEASE" },
    { propertyTypes: ["HOUSE", "FLAT"] },
    { propertyTypes: ["ROOM", "ROOM"] },
    { propertyTypes: "HOUSE" },
    { minPriceCents: 12.5 },
    { maxPriceCents: DB_INT_MAX + 1 },
    { minBedrooms: -1 },
    { minAreaM2: 0.5 },
    { city: " · " },
    { city: "x".repeat(101) },
    { province: " " },
    { province: "Gir%" },
    { province: "x".repeat(101) },
    { propertyType: "HOUSE" },
  ])("rejects invalid filters: %j", (input) => {
    expect(setPreferenceSchema.safeParse(input).success).toBe(false);
  });

  it("reports an inverted range on the maximum price field", () => {
    const result = setPreferenceSchema.safeParse({
      minPriceCents: 10,
      maxPriceCents: 9,
    });
    expect(result.error?.flatten().fieldErrors.maxPriceCents).toHaveLength(1);
  });
});
