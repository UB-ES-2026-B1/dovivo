import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const config = vi.hoisted(() => ({
  APP_VERSION: undefined as string | undefined,
}));
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock("~/env", () => ({ env: config }));
vi.mock("~/server/db", () => ({ db: { $queryRaw: queryRaw } }));

describe("GET /api/health", () => {
  beforeEach(() => {
    config.APP_VERSION = undefined;
    queryRaw.mockReset().mockResolvedValue([{ "?column?": 1 }]);
  });

  it("answers 200 with the deployed commit SHA", async () => {
    config.APP_VERSION = "0123456789abcdef0123456789abcdef01234567";

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ok",
      db: "up",
      version: "0123456789abcdef0123456789abcdef01234567",
    });
  });

  it('reports "dev" when no version was passed to the build', async () => {
    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ version: "dev" });
  });

  it("answers 503 with the version when the database is down", async () => {
    config.APP_VERSION = "abc1234";
    queryRaw.mockRejectedValue(new Error("connection refused"));

    const res = await GET();

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      status: "error",
      db: "down",
      version: "abc1234",
    });
  });

  it("only exposes status, db and version", async () => {
    config.APP_VERSION = "abc1234";

    const body = (await (await GET()).json()) as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(["db", "status", "version"]);
  });
});
