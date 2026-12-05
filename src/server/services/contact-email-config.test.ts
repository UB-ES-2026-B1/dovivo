import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("CONTACT_EMAIL configuration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("SKIP_ENV_VALIDATION", "");
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(["", "team@example.com"])(
    "accepts an empty or bare address: '%s'",
    async (address) => {
      vi.stubEnv("CONTACT_EMAIL", address);
      const { env } = await import("~/env");
      expect(env.CONTACT_EMAIL).toBe(address || undefined);
    },
  );

  it.each(["Team <team@example.com>", "a@example.com,b@example.com"])(
    "rejects a display name or list: '%s'",
    async (address) => {
      vi.stubEnv("CONTACT_EMAIL", address);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await expect(import("~/env")).rejects.toThrow(
        "Invalid environment variables",
      );
    },
  );
});
