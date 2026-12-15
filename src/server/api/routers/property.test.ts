import { type ListingStatus, type PrismaClient } from "@prisma/client";
import { type TRPCError } from "@trpc/server";
import { type Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { validListing } from "~/lib/validators/property.fixtures";
import { createCaller } from "~/server/api/root";
import { myListingSelect } from "~/server/services/my-listings";
import { propertyDetailSelect } from "~/server/services/property-detail";

/**
 * Unit tests for the property router. Prisma is replaced by a small fake so no database is needed;
 * we assert on the query arguments the router builds and on how it handles the rows returned.
 */

const fakeDb = {
  property: {
    findMany: vi.fn(),
    count: vi.fn(),
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
};

const ownerSession: Session = {
  user: { id: "owner_1", role: "USER" },
  expires: new Date(Date.now() + 60_000).toISOString(),
};

const otherSession: Session = {
  user: { id: "user_2", role: "USER" },
  expires: new Date(Date.now() + 60_000).toISOString(),
};

const makeCaller = (session: Session | null) =>
  createCaller({
    // The router only touches `db.property`, so a narrow fake is enough. Cast through `unknown`
    // because the fake does not implement the whole PrismaClient surface.
    db: fakeDb as unknown as PrismaClient,
    session,
    clientIp: null,
    headers: new Headers(),
  });

const baseProperty = {
  id: "prop_1",
  ownerId: "owner_1",
  status: "PUBLISHED",
  deletedAt: null,
  images: [],
  owner: { id: "owner_1", name: "Owner", image: null },
};

beforeEach(() => {
  vi.resetAllMocks();
  // The timing middleware logs every call; keep the test output clean.
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("property.byId", () => {
  it("returns NOT_FOUND when the listing does not exist", async () => {
    fakeDb.property.findUnique.mockResolvedValue(null);

    await expect(
      makeCaller(null).property.byId({ id: "missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns NOT_FOUND for a soft-deleted listing, even for its owner", async () => {
    fakeDb.property.findUnique.mockResolvedValue({
      ...baseProperty,
      deletedAt: new Date(),
    });

    await expect(
      makeCaller(ownerSession).property.byId({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      makeCaller(null).property.byId({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns a draft only to its owner", async () => {
    fakeDb.property.findUnique.mockResolvedValue({
      ...baseProperty,
      status: "DRAFT",
    });

    await expect(
      makeCaller(ownerSession).property.byId({ id: "prop_1" }),
    ).resolves.toMatchObject({ id: "prop_1", status: "DRAFT" });
    await expect(
      makeCaller(otherSession).property.byId({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      makeCaller(null).property.byId({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("is public for published, reserved and closed listings", async () => {
    for (const status of ["PUBLISHED", "RESERVED", "CLOSED"]) {
      fakeDb.property.findUnique.mockResolvedValue({ ...baseProperty, status });

      await expect(
        makeCaller(null).property.byId({ id: "prop_1" }),
      ).resolves.toMatchObject({ id: "prop_1", status });
    }
  });

  it("queries with the public detail select", async () => {
    fakeDb.property.findUnique.mockResolvedValue(baseProperty);

    await makeCaller(null).property.byId({ id: "prop_1" });

    expect(fakeDb.property.findUnique).toHaveBeenCalledWith({
      where: { id: "prop_1" },
      select: propertyDetailSelect,
    });
  });

  it("does not return deletedAt", async () => {
    fakeDb.property.findUnique.mockResolvedValue(baseProperty);

    const property = await makeCaller(null).property.byId({ id: "prop_1" });

    expect(property).not.toHaveProperty("deletedAt");
  });

  it("rejects an empty or oversized id before querying", async () => {
    for (const id of ["", "   ", "x".repeat(51)]) {
      await expect(
        makeCaller(null).property.byId({ id }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(fakeDb.property.findUnique).not.toHaveBeenCalled();
  });
});

describe("property.create", () => {
  const listing = {
    ...validListing,
    bedrooms: 3,
    bathrooms: 1,
    areaM2: 80,
    neighborhood: "Vila de Gràcia",
  };
  // Normalised copies used by the location filters.
  const searchColumns = {
    citySearch: "barcelona",
    provinceSearch: "barcelona",
    neighborhoodSearch: "vila de gracia",
  };

  it("returns UNAUTHORIZED without a session and never writes", async () => {
    await expect(
      makeCaller(null).property.create(listing),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(fakeDb.property.create).not.toHaveBeenCalled();
  });

  it("creates a DRAFT owned by the user in the session", async () => {
    const created = { id: "prop_new", ...listing, ownerId: "owner_1" };
    fakeDb.property.create.mockResolvedValue(created);

    await expect(
      makeCaller(ownerSession).property.create(listing),
    ).resolves.toEqual(created);
    // No status in `data`: the column defaults to DRAFT until `publish`.
    expect(fakeDb.property.create).toHaveBeenCalledWith({
      data: { ...listing, ...searchColumns, ownerId: "owner_1" },
    });
  });

  it("ignores an owner, status or publish date sent in the body", async () => {
    fakeDb.property.create.mockResolvedValue({ id: "prop_new" });

    // Not allowed by the input type; a hand-crafted request could still send them.
    const input = {
      ...listing,
      ownerId: "user_2",
      status: "PUBLISHED",
      publishedAt: new Date(),
    } as typeof listing;
    await makeCaller(ownerSession).property.create(input);

    expect(fakeDb.property.create).toHaveBeenCalledWith({
      data: { ...listing, ...searchColumns, ownerId: "owner_1" },
    });
  });

  it("saves the optional fields and stores empty texts as null, never as an empty string", async () => {
    fakeDb.property.create.mockResolvedValue({ id: "prop_new" });

    await makeCaller(ownerSession).property.create({
      ...validListing,
      floor: " 3r ",
      neighborhood: "",
      postalCode: "",
      hasElevator: true,
      hasParking: false,
      isFurnished: true,
    });

    expect(fakeDb.property.create).toHaveBeenCalledWith({
      data: {
        ...validListing,
        floor: "3r",
        neighborhood: null,
        postalCode: null,
        hasElevator: true,
        hasParking: false,
        isFurnished: true,
        citySearch: "barcelona",
        provinceSearch: "barcelona",
        neighborhoodSearch: null,
        ownerId: "owner_1",
      },
    });
  });

  it("normalises the search keys: no accents, plain apostrophe, no neighbourhood → null (US-10)", async () => {
    fakeDb.property.create.mockResolvedValue({ id: "prop_1" });

    await makeCaller(ownerSession).property.create({
      ...validListing,
      city: "L’Hospitalet de Llobregat",
      province: "Málaga",
    });

    expect(fakeDb.property.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        city: "L’Hospitalet de Llobregat",
        citySearch: "l'hospitalet de llobregat",
        province: "Málaga",
        provinceSearch: "malaga",
        neighborhoodSearch: null,
        ownerId: "owner_1",
      }) as unknown,
    });
  });

  it.each([
    ["a missing city", { city: undefined }, "city"],
    ["a zero price", { priceCents: 0 }, "priceCents"],
    ["a zero area", { areaM2: 0 }, "areaM2"],
    ["negative bathrooms", { bathrooms: -1 }, "bathrooms"],
  ])(
    "rejects %s with BAD_REQUEST on that field and creates nothing",
    async (_label, change, field) => {
      const error: unknown = await makeCaller(ownerSession)
        .property.create({ ...listing, ...change } as typeof listing)
        .catch((e: unknown) => e);

      expect(error).toMatchObject({ code: "BAD_REQUEST" });
      // The error formatter sends this to the client as `data.zodError.fieldErrors`.
      const cause = (error as TRPCError).cause;
      expect(cause).toBeInstanceOf(ZodError);
      expect((cause as ZodError).flatten().fieldErrors).toHaveProperty(field);
      expect(fakeDb.property.create).not.toHaveBeenCalled();
    },
  );
});

describe("property.publish", () => {
  it("returns UNAUTHORIZED without a session and never writes", async () => {
    await expect(
      makeCaller(null).property.publish({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(fakeDb.property.updateMany).not.toHaveBeenCalled();
  });

  it("publishes a draft atomically, scoped to its owner", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 1 });
    fakeDb.property.findUniqueOrThrow.mockResolvedValue(baseProperty);

    await expect(
      makeCaller(ownerSession).property.publish({ id: "prop_1" }),
    ).resolves.toEqual(baseProperty);

    expect(fakeDb.property.updateMany).toHaveBeenCalledWith({
      where: {
        id: "prop_1",
        ownerId: "owner_1",
        deletedAt: null,
        status: "DRAFT",
      },
      data: { status: "PUBLISHED", publishedAt: expect.any(Date) as Date },
    });
  });

  it("returns NOT_FOUND for a soft-deleted listing", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue({
      ownerId: "owner_1",
      deletedAt: new Date(),
    });

    await expect(
      makeCaller(ownerSession).property.publish({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns FORBIDDEN when the listing belongs to someone else", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue({
      ownerId: "other_user",
      deletedAt: null,
    });

    await expect(
      makeCaller(ownerSession).property.publish({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("returns CONFLICT when the listing is not a draft", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue({
      ownerId: "owner_1",
      deletedAt: null,
    });

    await expect(
      makeCaller(ownerSession).property.publish({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fakeDb.property.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});

describe("property.setStatus", () => {
  const id = baseProperty.id;

  it.each([
    ["PUBLISHED", "RESERVED", "changed"],
    ["PUBLISHED", "CLOSED", "changed"],
    ["RESERVED", "PUBLISHED", "changed"],
    ["RESERVED", "CLOSED", "changed"],
    ["CLOSED", "PUBLISHED", "changed"],
    ["CLOSED", "RESERVED", "conflict"],
    ["DRAFT", "PUBLISHED", "conflict"],
    ["DRAFT", "RESERVED", "conflict"],
    ["DRAFT", "CLOSED", "conflict"],
    ["PUBLISHED", "PUBLISHED", "unchanged"],
    ["RESERVED", "RESERVED", "unchanged"],
    ["CLOSED", "CLOSED", "unchanged"],
  ] as const)("%s → %s: %s", async (source, status, outcome) => {
    let matched = false;
    fakeDb.property.updateMany.mockImplementation(
      ({ where }: { where: { status: { in: ListingStatus[] } } }) => {
        matched = where.status.in.includes(source);
        return { count: Number(matched) };
      },
    );
    fakeDb.property.findUnique.mockResolvedValue({
      ...baseProperty,
      status: source,
    });

    const result = makeCaller(ownerSession).property.setStatus({ id, status });
    if (outcome === "conflict") {
      await expect(result).rejects.toMatchObject({ code: "CONFLICT" });
    } else {
      await expect(result).resolves.toEqual({ id, status });
    }

    expect(matched).toBe(outcome === "changed");
    expect(fakeDb.property.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        id,
        ownerId: ownerSession.user.id,
        deletedAt: null,
        status: { in: expect.any(Array) as ListingStatus[] },
      },
      data: { status },
    });
    expect(fakeDb.property.findUnique).toHaveBeenCalledTimes(matched ? 0 : 1);
  });

  it.each([
    ["missing", null, "NOT_FOUND"],
    ["deleted", { ...baseProperty, deletedAt: new Date() }, "NOT_FOUND"],
    ["another owner's", baseProperty, "FORBIDDEN"],
  ])("rejects a %s listing even on a retry", async (_label, row, code) => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue(row);
    await expect(
      makeCaller(otherSession).property.setStatus({ id, status: "PUBLISHED" }),
    ).rejects.toMatchObject({ code });
  });

  it("requires a session and a valid target status and id", async () => {
    await expect(
      makeCaller(null).property.setStatus({ id, status: "RESERVED" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const caller = makeCaller(ownerSession);
    for (const status of ["DRAFT", "SOLD", "RENTED"]) {
      await expect(
        // @ts-expect-error Exercise invalid inputs sent over the wire.
        caller.property.setStatus({ id, status }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(
      caller.property.setStatus({ id: " ", status: "CLOSED" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fakeDb.property.updateMany).not.toHaveBeenCalled();
  });
});

describe("protectedProcedure", () => {
  it("returns UNAUTHORIZED without a session", async () => {
    await expect(makeCaller(null).property.mine()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(fakeDb.property.findMany).not.toHaveBeenCalled();
  });
});

describe("property.mine", () => {
  it("lists only the user's listings in any status, excluding soft-deleted ones, last edited first", async () => {
    fakeDb.property.findMany.mockResolvedValue([]);

    await makeCaller(ownerSession).property.mine();

    expect(fakeDb.property.findMany).toHaveBeenCalledWith({
      where: { ownerId: "owner_1", deletedAt: null },
      select: myListingSelect,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
  });

  it("returns cards with status, dates and the cover, without internal columns", async () => {
    const updatedAt = new Date("2026-11-30T10:00:00Z");
    fakeDb.property.findMany.mockResolvedValue([
      {
        id: "prop_1",
        title: "Pis",
        status: "DRAFT",
        createdAt: updatedAt,
        updatedAt,
        publishedAt: null,
        images: [
          {
            url: "https://cdn/a.jpg",
            thumbnailUrl: null,
            alt: null,
            width: 1,
            height: 1,
          },
        ],
      },
      { id: "prop_2", title: "Casa", status: "CLOSED", images: [] },
    ]);

    const [draft, closed] = await makeCaller(ownerSession).property.mine();

    expect(draft).toMatchObject({
      id: "prop_1",
      status: "DRAFT",
      updatedAt,
      publishedAt: null,
      cover: { thumbnailUrl: null },
    });
    expect(draft).not.toHaveProperty("images");
    expect(closed).toMatchObject({ status: "CLOSED", cover: null });
    // The select is what keeps internal columns out of the response.
    expect(myListingSelect).not.toHaveProperty("ownerId");
    expect(myListingSelect).not.toHaveProperty("deletedAt");
    expect(myListingSelect).not.toHaveProperty("address");
  });
});

describe("property.update", () => {
  const edit = { id: "prop_1", ...validListing };
  // Optional fields the form left empty: cleared, not kept (`undefined` would keep them).
  const cleared = {
    bedrooms: null,
    bathrooms: null,
    areaM2: null,
    floor: null,
    neighborhood: null,
    postalCode: null,
    hasElevator: false,
    hasParking: false,
    isFurnished: false,
  };

  it("returns UNAUTHORIZED without a session and never writes", async () => {
    await expect(makeCaller(null).property.update(edit)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(fakeDb.property.updateMany).not.toHaveBeenCalled();
  });

  it("replaces the listing atomically, scoped to its owner, and returns it", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 1 });
    fakeDb.property.findUniqueOrThrow.mockResolvedValue(baseProperty);

    await expect(
      makeCaller(ownerSession).property.update(edit),
    ).resolves.toEqual(baseProperty);

    expect(fakeDb.property.updateMany).toHaveBeenCalledWith({
      where: { id: "prop_1", ownerId: "owner_1", deletedAt: null },
      data: {
        ...validListing,
        ...cleared,
        citySearch: "barcelona",
        provinceSearch: "barcelona",
        neighborhoodSearch: null,
      },
    });
  });

  it("saves the optional fields and recomputes the search keys (US-10)", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 1 });
    fakeDb.property.findUniqueOrThrow.mockResolvedValue(baseProperty);

    await makeCaller(ownerSession).property.update({
      ...edit,
      city: "L’Hospitalet de Llobregat",
      province: "CÁDIZ",
      neighborhood: "Santa Eulàlia",
      bedrooms: 2,
      floor: "",
      hasParking: true,
    });

    expect(fakeDb.property.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bedrooms: 2,
          floor: null,
          hasParking: true,
          hasElevator: false,
          citySearch: "l'hospitalet de llobregat",
          province: "CÁDIZ",
          provinceSearch: "cadiz",
          neighborhoodSearch: "santa eulalia",
        }) as unknown,
      }),
    );
  });

  it("never writes the owner, status or dates sent in the body", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 1 });
    fakeDb.property.findUniqueOrThrow.mockResolvedValue(baseProperty);

    // Not allowed by the input type; a hand-crafted request could still send them.
    const input = {
      ...edit,
      ownerId: "owner_1",
      status: "PUBLISHED",
      publishedAt: new Date(),
      deletedAt: null,
    } as typeof edit;
    await makeCaller(ownerSession).property.update(input);

    const [[{ data }]] = fakeDb.property.updateMany.mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    for (const key of ["ownerId", "status", "publishedAt", "deletedAt", "id"]) {
      expect(data).not.toHaveProperty(key);
    }
  });

  it("validates like create: BAD_REQUEST and no write for an invalid listing", async () => {
    await expect(
      makeCaller(ownerSession).property.update({ ...edit, priceCents: 0 }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      makeCaller(ownerSession).property.update({ ...edit, id: "" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fakeDb.property.updateMany).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for a missing or soft-deleted listing", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValueOnce(null);
    fakeDb.property.findUnique.mockResolvedValueOnce({
      ownerId: "owner_1",
      deletedAt: new Date(),
    });

    for (let i = 0; i < 2; i++) {
      await expect(
        makeCaller(ownerSession).property.update(edit),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(fakeDb.property.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("returns FORBIDDEN when the listing belongs to someone else", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue({
      ownerId: "owner_1",
      deletedAt: null,
    });

    await expect(
      makeCaller(otherSession).property.update(edit),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fakeDb.property.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "prop_1", ownerId: "user_2", deletedAt: null },
      }),
    );
  });
});

describe("property.delete", () => {
  it("returns UNAUTHORIZED without a session and never writes", async () => {
    await expect(
      makeCaller(null).property.delete({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(fakeDb.property.updateMany).not.toHaveBeenCalled();
  });

  it("soft-deletes atomically, scoped to its owner, and never removes the row", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      makeCaller(ownerSession).property.delete({ id: "prop_1" }),
    ).resolves.toEqual({ id: "prop_1" });

    expect(fakeDb.property.updateMany).toHaveBeenCalledWith({
      where: { id: "prop_1", ownerId: "owner_1", deletedAt: null },
      data: { deletedAt: expect.any(Date) as Date },
    });
  });

  it("returns NOT_FOUND when it is already deleted", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue({
      ownerId: "owner_1",
      deletedAt: new Date(),
    });

    await expect(
      makeCaller(ownerSession).property.delete({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns FORBIDDEN when the listing belongs to someone else", async () => {
    fakeDb.property.updateMany.mockResolvedValue({ count: 0 });
    fakeDb.property.findUnique.mockResolvedValue({
      ownerId: "owner_1",
      deletedAt: null,
    });

    await expect(
      makeCaller(otherSession).property.delete({ id: "prop_1" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("property.list", () => {
  it("returns BAD_REQUEST for an unknown sort without querying", async () => {
    await expect(
      // @ts-expect-error Exercise an invalid input sent over the wire.
      makeCaller(null).property.list({ sort: "OLDEST" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fakeDb.property.findMany).not.toHaveBeenCalled();
  });

  it.each([
    "",
    "legacy_id",
    "NEWEST:",
    "NEWEST:p:1",
    "PRICE_ASC:p1:120",
    "OLDEST:p1:120",
    "NEWEST:p1:not-a-date",
    "PRICE_ASC:p1:null",
    "AREA_DESC:p1:2147483648",
  ])(
    "returns BAD_REQUEST for a malformed or mismatched cursor (%j) without querying",
    async (cursor) => {
      await expect(
        makeCaller(null).property.list({ cursor }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      expect(fakeDb.property.findMany).not.toHaveBeenCalled();
      expect(fakeDb.property.count).not.toHaveBeenCalled();
    },
  );

  it("rejects a bare cuid under any sort other than NEWEST", async () => {
    await expect(
      makeCaller(null).property.list({
        sort: "PRICE_ASC",
        cursor: "cm12345678901234567890123",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fakeDb.property.findUnique).not.toHaveBeenCalled();
    expect(fakeDb.property.findMany).not.toHaveBeenCalled();
  });

  it("is public and returns cards with a cover instead of the image list", async () => {
    fakeDb.property.findMany.mockResolvedValue([
      {
        id: "prop_1",
        title: "Casa amb jardí",
        listingType: "SALE",
        propertyType: "HOUSE",
        priceCents: 30_000_000,
        currency: "EUR",
        areaM2: 120,
        bedrooms: 4,
        neighborhood: null,
        city: "Lleida",
        province: "Lleida",
        images: [],
      },
    ]);
    fakeDb.property.count.mockResolvedValue(1);

    const page = await makeCaller(null).property.list({ listingType: "SALE" });

    expect(page.nextCursor).toBeUndefined();
    expect(page.total).toBe(1);
    expect(page.items).toEqual([
      expect.objectContaining({ id: "prop_1", cover: null }),
    ]);
    // The query itself is covered by src/server/services/property-list.test.ts.
  });

  it("returns BAD_REQUEST for a price filter that doesn't fit an Int, without querying", async () => {
    await expect(
      makeCaller(null).property.list({ maxPriceCents: 3_000_000_000 }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fakeDb.property.findMany).not.toHaveBeenCalled();
  });
});
