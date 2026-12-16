import { describe, expect, it } from "vitest";

import {
  createPropertySchema,
  DB_INT_MAX,
  listingStatusSources,
  nextListingStatuses,
  propertyFiltersSchema,
  savedSearchFiltersSchema,
  updatePropertySchema,
} from "./property";
import { validListing } from "./property.fixtures";

describe("savedSearchFiltersSchema", () => {
  it("keeps the search filters but drops sort and pagination state", () => {
    const parsed = savedSearchFiltersSchema.parse({
      listingType: "RENT",
      city: "Barcelona",
      maxPriceCents: 150_000,
      limit: 20,
      sort: "PRICE_ASC",
      cursor: "prop_1",
    });

    expect(parsed).toEqual({
      listingType: "RENT",
      city: "Barcelona",
      maxPriceCents: 150_000,
    });
  });
});

describe("propertyFiltersSchema", () => {
  it("defaults to NEWEST", () => {
    expect(propertyFiltersSchema.parse({}).sort).toBe("NEWEST");
  });

  it.each(["NEWEST", "PRICE_ASC", "PRICE_DESC", "AREA_DESC"])(
    "accepts %s",
    (sort) => {
      expect(propertyFiltersSchema.parse({ sort }).sort).toBe(sort);
    },
  );

  it.each([
    "minPriceCents",
    "maxPriceCents",
    "minBedrooms",
    "minBathrooms",
    "minAreaM2",
    "maxAreaM2",
  ])(
    "rejects a %s that doesn't fit an Int and accepts the largest one",
    (field) => {
      expect(
        propertyFiltersSchema.safeParse({ [field]: DB_INT_MAX + 1 }).success,
      ).toBe(false);
      expect(
        propertyFiltersSchema.safeParse({ [field]: DB_INT_MAX }).success,
      ).toBe(true);
    },
  );

  it.each(["minAreaM2", "maxAreaM2"])(
    "rejects a negative or decimal %s",
    (field) => {
      expect(propertyFiltersSchema.safeParse({ [field]: -1 }).success).toBe(
        false,
      );
      expect(propertyFiltersSchema.safeParse({ [field]: 80.5 }).success).toBe(
        false,
      );
    },
  );

  it.each([
    ["city", "."],
    ["city", "·"],
    ["city", " .. "],
    ["neighborhood", "."],
    ["neighborhood", "·"],
  ])("rejects a %s that is empty once normalised (%j)", (field, value) => {
    expect(propertyFiltersSchema.safeParse({ [field]: value }).success).toBe(
      false,
    );
  });

  it("accepts a city with accents and a middle dot", () => {
    expect(
      propertyFiltersSchema.safeParse({
        city: "L'Hospitalet",
        neighborhood: "Paral·lel",
      }).success,
    ).toBe(true);
  });

  it("rejects a hasParking that is not a boolean", () => {
    expect(propertyFiltersSchema.safeParse({ hasParking: "yes" }).success).toBe(
      false,
    );
  });

  it("applies the same limit to saved searches", () => {
    expect(
      savedSearchFiltersSchema.safeParse({ maxPriceCents: DB_INT_MAX + 1 })
        .success,
    ).toBe(false);
  });
});

const fieldErrors = (
  input: Record<string, unknown>,
): Record<string, string[] | undefined> =>
  createPropertySchema.safeParse(input).error?.flatten().fieldErrors ?? {};

describe("createPropertySchema", () => {
  it("accepts a listing with only the required fields", () => {
    expect(createPropertySchema.parse(validListing)).toEqual(validListing);
  });

  it("accepts every optional field", () => {
    const full = {
      ...validListing,
      bedrooms: 3,
      bathrooms: 0,
      areaM2: 80,
      floor: "3r",
      neighborhood: "Vila de Gràcia",
      postalCode: "08012",
      hasElevator: true,
      hasParking: false,
      isFurnished: true,
    };
    expect(createPropertySchema.parse(full)).toEqual(full);
  });

  it.each([
    "title",
    "description",
    "listingType",
    "propertyType",
    "priceCents",
    "address",
    "city",
    "province",
  ])("reports a missing %s on its field", (field) => {
    const input: Record<string, unknown> = { ...validListing };
    delete input[field];
    expect(fieldErrors(input)[field]).toBeDefined();
  });

  it.each([
    ["a zero price", { priceCents: 0 }, "priceCents"],
    ["a negative price", { priceCents: -100 }, "priceCents"],
    [
      "a price that doesn't fit an Int",
      { priceCents: DB_INT_MAX + 1 },
      "priceCents",
    ],
    ["a price with decimals", { priceCents: 100.5 }, "priceCents"],
    ["a zero area", { areaM2: 0 }, "areaM2"],
    ["negative bedrooms", { bedrooms: -1 }, "bedrooms"],
    ["negative bathrooms", { bathrooms: -1 }, "bathrooms"],
    ["an unknown property type", { propertyType: "CASTLE" }, "propertyType"],
    ["a blank city", { city: "   " }, "city"],
    ["a city of only punctuation", { city: ".." }, "city"],
    ["a city of only middle dots", { city: "··" }, "city"],
    ["a too long address", { address: "a".repeat(201) }, "address"],
    ["a postal code with letters", { postalCode: "08A12" }, "postalCode"],
    ["a too short postal code", { postalCode: "8012" }, "postalCode"],
    ["a too long postal code", { postalCode: "080123" }, "postalCode"],
    ["a postal code of province 00", { postalCode: "00000" }, "postalCode"],
    ["a postal code of province 53", { postalCode: "53001" }, "postalCode"],
    ["a postal code of province 99", { postalCode: "99999" }, "postalCode"],
  ])("rejects %s", (_label, change, field) => {
    expect(fieldErrors({ ...validListing, ...change })[field]).toBeDefined();
  });

  it("accepts the largest price an Int can hold", () => {
    expect(
      createPropertySchema.safeParse({
        ...validListing,
        priceCents: DB_INT_MAX,
      }).success,
    ).toBe(true);
  });

  it.each(["01001", "08012", "28013", "46001", "52001"])(
    "accepts the postal code %s",
    (postalCode) => {
      expect(
        createPropertySchema.parse({ ...validListing, postalCode }).postalCode,
      ).toBe(postalCode);
    },
  );

  it("removes the spaces of a postal code", () => {
    expect(
      createPropertySchema.parse({ ...validListing, postalCode: " 08 012 " })
        .postalCode,
    ).toBe("08012");
  });

  it("reports a postal code typed with spaces with the postal code message", () => {
    expect(fieldErrors({ ...validListing, postalCode: "08 0123" })).toEqual({
      postalCode: ["Invalid postal code (5 digits, starting with 01-52)"],
    });
  });

  it("stores empty optional text fields as null so they can be cleared", () => {
    const parsed = createPropertySchema.parse({
      ...validListing,
      floor: "",
      neighborhood: "  ",
      postalCode: "",
    });
    expect(parsed.floor).toBeNull();
    expect(parsed.neighborhood).toBeNull();
    expect(parsed.postalCode).toBeNull();
  });

  it("accepts null for the optional text fields", () => {
    const parsed = createPropertySchema.parse({
      ...validListing,
      floor: null,
      neighborhood: null,
      postalCode: null,
    });
    expect(parsed.floor).toBeNull();
    expect(parsed.neighborhood).toBeNull();
    expect(parsed.postalCode).toBeNull();
  });

  it("leaves omitted optional fields undefined", () => {
    const parsed = createPropertySchema.parse(validListing);
    expect(parsed).not.toHaveProperty("floor");
    expect(parsed).not.toHaveProperty("postalCode");
  });

  it("strips the owner, the status and other fields the client must not set", () => {
    const parsed = createPropertySchema.parse({
      ...validListing,
      ownerId: "someone_else",
      status: "PUBLISHED",
      publishedAt: new Date(),
    });
    expect(parsed).toEqual(validListing);
  });
});

describe("updatePropertySchema", () => {
  it("is the publish schema plus the id, stripping fields the client must not set", () => {
    const parsed = updatePropertySchema.parse({
      id: " prop_1 ",
      ...validListing,
      ownerId: "someone_else",
      status: "PUBLISHED",
      deletedAt: null,
    });
    expect(parsed).toEqual({ id: "prop_1", ...validListing });
  });

  it("requires the id and applies the publish rules", () => {
    expect(updatePropertySchema.safeParse(validListing).success).toBe(false);
    expect(
      updatePropertySchema.safeParse({
        id: "prop_1",
        ...validListing,
        title: "Pis",
      }).success,
    ).toBe(false);
    expect(
      updatePropertySchema.safeParse({
        id: "prop_1",
        ...validListing,
        postalCode: "99999",
      }).success,
    ).toBe(false);
  });
});

describe("nextListingStatuses", () => {
  it.each([
    ["DRAFT", []],
    ["PUBLISHED", ["RESERVED", "CLOSED"]],
    ["RESERVED", ["PUBLISHED", "CLOSED"]],
    ["CLOSED", ["PUBLISHED"]],
  ] as const)("from %s offers %j", (current, expected) => {
    expect(nextListingStatuses(current)).toEqual(expected);
  });

  it("never offers the current status or a draft as a target", () => {
    for (const [target, sources] of Object.entries(listingStatusSources)) {
      expect(sources).not.toContain(target);
      expect(sources).not.toContain("DRAFT");
    }
  });
});
