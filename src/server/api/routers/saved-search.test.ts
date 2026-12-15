import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCaller } from "~/server/api/root";
import { type AppPrismaClient } from "~/server/db-omit";

const savedSearch = {
  count: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  updateManyAndReturn: vi.fn(),
  deleteMany: vi.fn(),
};
const queryRaw = vi.fn();
const tx = { savedSearch, $queryRaw: queryRaw };
const db = {
  savedSearch,
  $transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
};

function caller(signedIn = true) {
  return createCaller({
    db: db as unknown as AppPrismaClient,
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
  queryRaw.mockResolvedValue([{ id: "me", alertsEnabled: true }]);
  savedSearch.count.mockResolvedValue(0);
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

  it("counts only the owner's searches, including paused ones, and rejects number 21", async () => {
    savedSearch.count.mockResolvedValueOnce(19).mockResolvedValueOnce(20);
    savedSearch.create.mockResolvedValue(row);
    const api = caller();
    await api.create(row);
    await expect(
      api.create({ ...row, alertsEnabled: false }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("20") as unknown,
    });
    expect(savedSearch.count).toHaveBeenCalledWith({ where: { userId: "me" } });
    expect(savedSearch.create).toHaveBeenCalledTimes(1);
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

  it("resumes from now, clearing the id, without skipping matches on a second enable", async () => {
    const api = caller();
    const resume = { id: row.id, alertsEnabled: true, name: "New name" };
    queryRaw.mockResolvedValueOnce([{ alertsEnabled: false }]);
    savedSearch.updateManyAndReturn.mockResolvedValue([row]);
    const start = Date.now();
    await api.update(resume);
    const [args] = savedSearch.updateManyAndReturn.mock.calls[0] as [
      { data: { lastAlertedAt: Date } },
    ];
    expect(args.data.lastAlertedAt.getTime()).toBeGreaterThanOrEqual(start);
    expect(args.data.lastAlertedAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(args).toMatchObject({
      where: { id: row.id, userId: "me" },
      data: {
        name: resume.name,
        alertsEnabled: true,
        lastAlertedPropertyId: null,
      },
    });
    await api.update(resume);
    expect(savedSearch.updateManyAndReturn.mock.calls[1]?.[0]).toMatchObject({
      data: { name: resume.name, alertsEnabled: true },
    });
    expect(
      savedSearch.updateManyAndReturn.mock.calls[1]?.[0],
    ).not.toHaveProperty("data.lastAlertedAt");
    queryRaw.mockResolvedValueOnce([]);
    await expect(api.update({ ...resume, id: "theirs" })).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
    expect(savedSearch.updateManyAndReturn).toHaveBeenCalledTimes(2);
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

  it("keeps a broken search editable and the rest of the page usable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    savedSearch.findMany.mockResolvedValue([
      { ...row, filters: { city: "private", minBedrooms: -1 } },
      { ...row, id: "a" },
    ]);
    const page = await caller().list({});
    expect(page.items).toEqual([
      { ...row, filters: null },
      { ...row, id: "a" },
    ]);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private");
    savedSearch.updateManyAndReturn.mockResolvedValue([row]);
    expect(await caller().update({ id: row.id, filters: row.filters })).toEqual(
      row,
    );
  });
});
