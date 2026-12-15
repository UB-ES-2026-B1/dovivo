import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { register } from "./instrumentation";
import { getEmailSender } from "./server/services/email";
import { runSavedSearchAlerts } from "./server/services/saved-search-alerts";

vi.mock("~/server/db", () => ({ db: {} }));
vi.mock("~/server/services/email", () => ({
  getAppUrl: () => "https://dovivo.test",
  getEmailSender: vi.fn(),
}));
vi.mock("~/server/services/saved-search-alerts", () => ({
  runSavedSearchAlerts: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NODE_ENV", "production");
  vi.mocked(getEmailSender).mockReturnValue({ send: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, "savedSearchAlertTimer");
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("saved search scheduler", () => {
  it("does not start on Edge, during builds or without SMTP", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await register();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    await register();
    expect(getEmailSender).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_PHASE", undefined);
    vi.mocked(getEmailSender).mockReturnValue(null);
    await register();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps one timer across registrations, skips overlap and resumes at the next page", async () => {
    vi.mocked(runSavedSearchAlerts).mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve("next"), 90_000)),
    );
    await register();
    await register();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(runSavedSearchAlerts).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runSavedSearchAlerts).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runSavedSearchAlerts).mock.calls[1]?.[3]).toBe("next");
  });
});
