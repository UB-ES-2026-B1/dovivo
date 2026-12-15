import { type PrismaClient, type UserPreference } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type SetPreferenceInput } from "~/lib/validators/preference";
import { createCaller } from "~/server/api/root";

type Row = Omit<UserPreference, "createdAt" | "updatedAt">;
type Key = { userId: string };
type Upsert = { where: Key; create: Row; update: Partial<Row> };
const rows = new Map<string, Row>();
const userPreference = {
  findUnique: vi.fn(
    ({ where }: { where: Key }) => rows.get(where.userId) ?? null,
  ),
  upsert: vi.fn(({ where, create, update }: Upsert) => {
    const current = rows.get(where.userId);
    const row = current ? { ...current, ...update } : create;
    rows.set(row.userId, row);
    return row;
  }),
};
const property = { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() };
const caller = (id: string | null) =>
  createCaller({
    db: { userPreference, property } as unknown as PrismaClient,
    session: id ? { user: { id, role: "USER" }, expires: "2099-01-01" } : null,
    clientIp: null,
    headers: new Headers(),
  });

beforeEach(() => {
  rows.clear();
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  property.findMany.mockResolvedValue([]);
  property.count.mockResolvedValue(0);
  property.groupBy.mockResolvedValue([]);
});

describe("preference.provinces", () => {
  it("requires a session before querying listings", async () => {
    await expect(caller(null).preference.provinces({})).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(property.groupBy).not.toHaveBeenCalled();
  });

  it.each([
    { limit: 0 },
    { limit: 51 },
    { limit: 1.5 },
    { cursor: " " },
    { cursor: "Gir%" },
    { cursor: "x".repeat(101) },
  ])("rejects invalid pagination: %j", async (input) => {
    await expect(
      caller("me").preference.provinces(input),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(property.groupBy).not.toHaveBeenCalled();
  });

  it("groups only public listings and stops on an empty catalogue", async () => {
    expect(await caller("me").preference.provinces({})).toStrictEqual({
      items: [],
      nextCursor: undefined,
    });
    expect(property.groupBy).toHaveBeenCalledWith({
      by: ["province"],
      where: { status: "PUBLISHED", deletedAt: null },
      orderBy: { province: "asc" },
      take: 51,
    });
  });

  it("keeps the original spelling for display but searches by the normalised key", async () => {
    const api = caller("me");
    property.groupBy
      .mockResolvedValueOnce([
        { province: "Malaga" },
        { province: "Málaga" },
        { province: "málaga" },
      ])
      .mockResolvedValueOnce([{ province: "málaga" }]);
    const first = await api.preference.provinces({ limit: 2 });
    expect(first).toEqual({
      items: ["Malaga", "Málaga"],
      nextCursor: "Málaga",
    });
    const last = await api.preference.provinces({
      limit: 2,
      cursor: first.nextCursor,
    });
    expect(property.groupBy).toHaveBeenLastCalledWith({
      by: ["province"],
      where: {
        status: "PUBLISHED",
        deletedAt: null,
        province: { gt: "Málaga" },
      },
      orderBy: { province: "asc" },
      take: 3,
    });
    expect(last).toStrictEqual({ items: ["málaga"], nextCursor: undefined });
    const saved = await api.preference.set({ province: first.items[1] });
    expect(saved.province).toBe("Málaga");
    await api.property.list(saved);
    expect(property.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ provinceSearch: "malaga" }) as unknown,
    });
  });

  it("skips unusable names across batches without losing valid options", async () => {
    property.groupBy
      .mockResolvedValueOnce([
        { province: "..." },
        { province: " A " },
        { province: "B%" },
      ])
      .mockResolvedValueOnce([
        { province: "C_" },
        { province: "D\\" },
        { province: "Girona" },
      ])
      .mockResolvedValueOnce([{ province: "Lleida" }]);
    const page = await caller("me").preference.provinces({ limit: 2 });
    expect(page).toStrictEqual({
      items: ["Girona", "Lleida"],
      nextCursor: undefined,
    });
    expect(property.groupBy.mock.calls[1]?.[0]).toMatchObject({
      where: { province: { gt: "B%" } },
    });
  });
});

describe("preference.get and preference.set", () => {
  it("requires a session before reading or writing", async () => {
    const { preference } = caller(null);
    const error = { code: "UNAUTHORIZED" };
    await expect(preference.get()).rejects.toMatchObject(error);
    await expect(preference.set({})).rejects.toMatchObject(error);
    expect(userPreference.findUnique).not.toHaveBeenCalled();
    expect(userPreference.upsert).not.toHaveBeenCalled();
  });

  it("rejects an injected owner before replacing preferences", async () => {
    const input = { userId: "other", city: "Girona" };
    await expect(caller("me").preference.set(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(userPreference.upsert).not.toHaveBeenCalled();
  });

  it("replaces and resets only the session user's row", async () => {
    const { preference } = caller("me");
    const empty = await preference.get();
    expect(empty).toEqual({ propertyTypes: [] });
    expect(rows.size).toBe(0);
    const input: SetPreferenceInput = {
      listingType: "RENT",
      propertyTypes: ["HOUSE", "APARTMENT"],
      minPriceCents: 0,
      maxPriceCents: 120_000,
      minBedrooms: 2,
      minAreaM2: 65,
      city: "  Vic ",
      province: " Barcelona ",
    };
    const saved = await preference.set(input);
    expect(saved).toEqual({ ...input, city: "Vic", province: "Barcelona" });
    expect(await caller("me").preference.get()).toEqual(saved);
    await caller("other").preference.set({ city: "Lleida" });
    await preference.set({ city: "Girona" });
    expect(rows.get("me")).toStrictEqual({
      userId: "me",
      listingType: null,
      propertyTypes: [],
      minPriceCents: null,
      maxPriceCents: null,
      minBedrooms: null,
      minAreaM2: null,
      city: "Girona",
      province: null,
    });
    await preference.set({});
    expect(await preference.get()).toEqual(empty);
    expect(await caller("other").preference.get()).toEqual({
      propertyTypes: [],
      city: "Lleida",
    });
    expect(rows.size).toBe(2);
  });

  it("applies defaults only when supplied and gives explicit filters priority", async () => {
    const api = caller("me");
    await api.preference.set({
      listingType: "RENT",
      propertyTypes: ["HOUSE", "STUDIO"],
      province: "Girona",
    });
    await api.property.list({ listingType: "SALE" });
    expect(userPreference.findUnique).not.toHaveBeenCalled();
    expect(property.count).toHaveBeenCalledWith({
      where: {
        status: "PUBLISHED",
        deletedAt: null,
        listingType: "SALE",
        priceCents: {},
      },
    });

    const defaults = await api.preference.get();
    await api.property.list(defaults);
    expect(property.count).toHaveBeenLastCalledWith({
      where: expect.objectContaining({
        listingType: "RENT",
        propertyType: { in: ["HOUSE", "STUDIO"] },
        provinceSearch: "girona",
      }) as unknown,
    });
    await api.property.list({
      ...defaults,
      listingType: "SALE",
      propertyType: "ROOM",
      province: "Lleida",
    });
    expect(property.count).toHaveBeenLastCalledWith({
      where: expect.objectContaining({
        listingType: "SALE",
        propertyType: "ROOM",
        provinceSearch: "lleida",
      }) as unknown,
    });
  });
});
