import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AppPrismaClient } from "~/server/db-omit";
import { type EmailSender } from "./email";
import * as propertyList from "./property-list";
import { runSavedSearchAlerts } from "./saved-search-alerts";

const search = {
  name: "Flats\r\n<nearby>",
  filters: {
    city: "Sant Cugat del Vallès",
    province: "ÁVILA",
    maxPriceCents: 150_000,
    listingType: "RENT",
  },
  createdAt: new Date("2026-11-01T10:00:00Z"),
  lastAlertedAt: null,
  lastAlertedPropertyId: null,
  email: "owner@example.test",
};
const listing = {
  id: "a/b",
  title: "Bright <flat> & terrace",
  publishedAt: new Date("2026-11-03T10:00:00Z"),
};
const tx = {
  $queryRaw: vi.fn(),
  property: { findMany: vi.fn() },
  savedSearch: { update: vi.fn() },
};
const candidates = vi.fn();
const db = {
  savedSearch: { findMany: candidates },
  $transaction: (fn: (client: typeof tx) => Promise<void>) => fn(tx),
} as unknown as AppPrismaClient;
const send = vi.fn<EmailSender["send"]>();
const run = (afterId?: string) =>
  runSavedSearchAlerts(db, { send }, "https://dovivo.test", afterId);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-04T10:00:00Z"));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  candidates.mockResolvedValue([{ id: "one" }]);
  tx.$queryRaw.mockResolvedValue([search]);
  tx.property.findMany.mockResolvedValue([listing]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("saved search alerts", () => {
  it("uses the public listing filters within a closed publication window and links every match", async () => {
    tx.property.findMany.mockResolvedValue([listing, { ...listing, id: "c" }]);
    await run();
    expect(tx.property.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: {
        AND: [
          {
            status: "PUBLISHED",
            deletedAt: null,
            listingType: "RENT",
            citySearch: "sant cugat del valles",
            provinceSearch: "avila",
            priceCents: { lte: 150_000 },
          },
          { owner: { blockedAt: null } },
          {
            publishedAt: {
              gt: search.createdAt,
              lte: new Date("2026-11-04T09:59:00Z"),
            },
          },
        ],
      },
      orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
      take: 100,
    });
    expect(send).toHaveBeenCalledTimes(1);
    const [message] = send.mock.calls[0]!;
    expect(message.to).toBe(search.email);
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.html).toContain("Flats &lt;nearby&gt;");
    expect(message.html).toContain("Bright &lt;flat&gt; &amp; terrace");
    expect(message.text).toContain(
      "Manage your alerts: https://dovivo.test/saved-searches",
    );
    expect(message.html).toContain(
      'href="https://dovivo.test/saved-searches">Manage your alerts</a>',
    );
    for (const id of ["a%2Fb", "c"]) {
      const url = `https://dovivo.test/properties/${id}`;
      expect(message.text).toContain(url);
      expect(message.html).toContain(`href="${url}"`);
    }
    expect(tx.savedSearch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "one" },
        data: {
          lastAlertedAt: listing.publishedAt,
          lastAlertedPropertyId: "c",
        },
      }),
    );
  });

  it("keeps the timestamp exclusive after resuming or for a legacy checkpoint", async () => {
    tx.$queryRaw.mockResolvedValue([
      { ...search, lastAlertedAt: listing.publishedAt },
    ]);
    tx.property.findMany.mockResolvedValue([]);
    await run();
    expect(tx.property.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { AND: [{}, {}, { publishedAt: { gt: listing.publishedAt } }] },
    });
    expect(send).not.toHaveBeenCalled();
    expect(tx.savedSearch.update).not.toHaveBeenCalled();
  });

  it("preserves listing alternatives alongside the pagination alternatives", async () => {
    const filter = { OR: [{ citySearch: "vic" }, { citySearch: "girona" }] };
    vi.spyOn(propertyList, "propertyListWhere").mockReturnValueOnce(filter);
    tx.$queryRaw.mockResolvedValue([
      {
        ...search,
        lastAlertedAt: listing.publishedAt,
        lastAlertedPropertyId: "a",
      },
    ]);
    await run();
    expect(tx.property.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: {
        AND: [
          filter,
          { owner: { blockedAt: null } },
          {
            OR: [
              { publishedAt: { gt: listing.publishedAt } },
              { publishedAt: listing.publishedAt, id: { gt: "a" } },
            ],
          },
        ],
      },
    });
  });

  it("rechecks disabled searches, missing email and blocked users when acquiring the lock", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await run();
    expect(candidates.mock.calls[0]?.[0]).toMatchObject({
      where: {
        alertsEnabled: true,
        user: { blockedAt: null, email: { not: null } },
      },
    });
    const [parts, id] = tx.$queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      string,
    ];
    expect(id).toBe("one");
    expect(parts.join("?").replace(/\s+/g, " ")).toContain(
      'WHERE s.id = ? AND s."alertsEnabled" AND u."blockedAt" IS NULL AND u.email IS NOT NULL FOR UPDATE OF s SKIP LOCKED',
    );
    expect(tx.property.findMany).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("skips a locked row in a simultaneous run and checkpoints only after SMTP accepts", async () => {
    tx.$queryRaw.mockResolvedValueOnce([search]).mockResolvedValueOnce([]);
    send.mockImplementationOnce(async () => {
      await run();
      expect(tx.savedSearch.update).not.toHaveBeenCalled();
    });
    await run();
    expect(send).toHaveBeenCalledTimes(1);
    expect(tx.savedSearch.update).toHaveBeenCalledTimes(1);
  });

  it("retries the same matches after SMTP failure and isolates invalid stored searches", async () => {
    candidates.mockResolvedValueOnce([{ id: "bad" }, { id: "one" }]);
    tx.$queryRaw.mockResolvedValueOnce([{ ...search, filters: { city: "." } }]);
    send.mockRejectedValueOnce(new Error(search.email));
    await run();
    expect(tx.property.findMany).toHaveBeenCalledTimes(1);
    expect(tx.savedSearch.update).not.toHaveBeenCalled();
    expect(vi.mocked(console.warn).mock.calls.flat().join(" ")).not.toContain(
      search.email,
    );
    await run();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(tx.savedSearch.update).toHaveBeenCalledTimes(1);
  });

  it("continues through more than 100 simultaneous publications, then later timestamps", async () => {
    const tied = Array.from({ length: 101 }, (_, i) => ({
      ...listing,
      id: `p${100 + i}`,
    }));
    const later = {
      ...listing,
      id: "a",
      publishedAt: new Date("2026-11-03T11:00:00Z"),
    };
    tx.property.findMany
      .mockResolvedValueOnce(tied.slice(0, 100))
      .mockResolvedValueOnce([...tied.slice(100), later]);
    tx.savedSearch.update.mockImplementation(
      ({
        data,
      }: {
        data: { lastAlertedAt: Date; lastAlertedPropertyId: string };
      }) => {
        tx.$queryRaw.mockResolvedValue([{ ...search, ...data }]);
      },
    );

    await run();
    expect(tx.savedSearch.update.mock.calls[0]?.[0]).toMatchObject({
      data: {
        lastAlertedAt: listing.publishedAt,
        lastAlertedPropertyId: "p199",
      },
    });
    await run();
    expect(tx.property.findMany.mock.calls[1]?.[0]).toMatchObject({
      where: {
        AND: [
          {},
          {},
          {
            publishedAt: {
              gte: listing.publishedAt,
              lte: new Date("2026-11-04T09:59:00Z"),
            },
            OR: [
              { publishedAt: { gt: listing.publishedAt } },
              { publishedAt: listing.publishedAt, id: { gt: "p199" } },
            ],
          },
        ],
      },
      take: 100,
    });
    expect(tx.savedSearch.update.mock.calls[1]?.[0]).toMatchObject({
      data: {
        lastAlertedAt: later.publishedAt,
        lastAlertedPropertyId: later.id,
      },
    });
    const links = send.mock.calls.flatMap(([message]) =>
      Array.from(
        message.text.matchAll(/\/properties\/(\w+)/g),
        (match) => match[1],
      ),
    );
    expect(links).toEqual([...tied, later].map(({ id }) => id));
  });

  it("rotates bounded pages even when every search is skipped", async () => {
    candidates.mockResolvedValueOnce(
      Array.from({ length: 25 }, (_, i) => ({ id: `s${i}` })),
    );
    tx.$queryRaw.mockResolvedValue([]);
    const cursor = await run();
    expect(cursor).toBe("s24");
    expect(await run(cursor)).toBeUndefined();
    expect(candidates.mock.calls[1]?.[0]).toMatchObject({
      where: { id: { gt: "s24" } },
      orderBy: { id: "asc" },
      take: 25,
    });
  });
});
