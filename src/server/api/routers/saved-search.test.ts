import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCaller } from "~/server/api/root";
import { type AppPrismaClient } from "~/server/db-omit";

const savedSearch = {
  findMany: vi.fn(),
  create: vi.fn(),
  updateManyAndReturn: vi.fn(),
  deleteMany: vi.fn(),
};

function caller(signedIn = true) {
  return createCaller({
    db: { savedSearch } as unknown as AppPrismaClient,
    session: signedIn
      ? { user: { id: "me", role: "USER" }, expires: new Date().toISOString() }
      : null,
    clientIp: null,
    headers: new Headers(),
  }).savedSearch;
}

const createdAt = new Date("2026-12-01T10:00:00Z");
const row = {
  id: "b",
  name: "Homes",
  filters: { city: "Girona" },
  alertsEnabled: true,
  lastAlertedAt: null,
  createdAt,
  updatedAt: createdAt,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("savedSearch", () => {
  it("requires a session for every operation", async () => {
    const guest = caller(false);
    for (const call of [
      () => guest.list({}),
      () => guest.create(row),
      () => guest.update(row),
      () => guest.delete(row),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
    for (const query of Object.values(savedSearch)) {
      expect(query).not.toHaveBeenCalled();
    }
  });

  it("creates for the session, defaults alerts on, and strips list state both ways", async () => {
    const filters = {
      city: " Girona ",
      limit: 3,
      sort: "PRICE_ASC",
      cursor: "c",
    };
    const input = {
      name: " Homes ",
      filters,
      userId: "other",
      lastAlertedAt: createdAt,
      lastAlertedPropertyId: "private",
    };
    savedSearch.create.mockResolvedValue({ ...row, filters });
    expect(await caller().create(input)).toEqual(row);
    expect(savedSearch.create.mock.calls[0]?.[0]).not.toHaveProperty(
      "select.lastAlertedPropertyId",
    );
    expect(savedSearch.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          userId: "me",
          name: row.name,
          filters: row.filters,
          alertsEnabled: true,
        },
      }),
    );
  });

  it("rejects invalid names, listing filters, empty patches and invalid pages", async () => {
    const api = caller();
    for (const call of [
      () => api.create({ name: " ", filters: {} }),
      () => api.create({ name: "x".repeat(101), filters: {} }),
      () => api.create({ name: row.name, filters: { minPriceCents: 0.1 } }),
      () => api.update({ id: row.id, filters: { city: "." } }),
      () => api.update({ id: row.id }),
      () => api.list({ limit: 51 }),
      () => api.list({ cursor: { createdAt, id: "" } }),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(savedSearch.create).not.toHaveBeenCalled();
    expect(savedSearch.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it("checks ownership in both writes without revealing private ids", async () => {
    savedSearch.updateManyAndReturn.mockResolvedValue([]);
    savedSearch.deleteMany.mockResolvedValue({ count: 0 });
    const input = { id: "theirs", userId: "other", name: "Mine" };
    await expect(caller().update(input)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(caller().delete(input)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const where = { id: "theirs", userId: "me" };
    expect(savedSearch.updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({ where, data: { name: "Mine" } }),
    );
    expect(savedSearch.deleteMany).toHaveBeenCalledWith({ where });
  });

  it("toggles alerts without rewriting filters and edits filters without enabling alerts", async () => {
    const { id } = row;
    for (const patch of [
      { alertsEnabled: false },
      { filters: { minBedrooms: 2, limit: 1 } },
      { alertsEnabled: true },
    ]) {
      savedSearch.updateManyAndReturn.mockResolvedValueOnce([
        { ...row, ...patch },
      ]);
      await caller().update({ id, ...patch });
    }
    expect(
      savedSearch.updateManyAndReturn.mock.calls.map(
        ([args]) => (args as { data: unknown }).data,
      ),
    ).toEqual([
      { alertsEnabled: false },
      { filters: { minBedrooms: 2 } },
      { alertsEnabled: true },
    ]);
    savedSearch.deleteMany.mockResolvedValue({ count: 1 });
    expect(await caller().delete({ id })).toEqual({ id });
  });

  it("pages only the owner's searches by creation date and id, even across a deleted cursor", async () => {
    const next = { ...row, id: "a" };
    savedSearch.findMany
      .mockResolvedValueOnce([
        { ...row, filters: { ...row.filters, sort: "NEWEST" } },
        next,
      ])
      .mockResolvedValueOnce([next]);
    const first = await caller().list({ limit: 1 });
    expect(first).toEqual({ items: [row], nextCursor: { createdAt, id: "b" } });
    expect(savedSearch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "me" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 2,
      }),
    );
    expect(await caller().list({ cursor: first.nextCursor })).toEqual({
      items: [next],
      nextCursor: undefined,
    });
    expect(savedSearch.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          userId: "me",
          OR: [
            { createdAt: { lt: createdAt } },
            { createdAt, id: { lt: "b" } },
          ],
        },
        take: 21,
      }),
    );
  });

  it("does not return invalid stored filters as a valid search", async () => {
    savedSearch.findMany.mockResolvedValue([
      { ...row, filters: { minBedrooms: -1 } },
    ]);
    await expect(caller().list({})).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });
});
