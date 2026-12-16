import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initialListingStatusState } from "~/app/my-listings/status-state";

const { setStatus, redirect, revalidatePath } = vi.hoisted(() => ({
  setStatus: vi.fn(),
  revalidatePath: vi.fn(),
  // Like Next's `redirect`, it throws so the action stops there.
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));

vi.mock("~/trpc/server", () => ({ api: { property: { setStatus } } }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { changeListingStatus } = await import("./status-actions");

function statusForm(
  status: string,
  { propertyId = "prop_1", listingType = "SALE" } = {},
): FormData {
  const form = new FormData();
  form.set("propertyId", propertyId);
  form.set("listingType", listingType);
  form.set("status", status);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("changeListingStatus", () => {
  it.each([
    ["RESERVED", "SALE", "reserved"],
    ["CLOSED", "SALE", "sold"],
    ["CLOSED", "RENT", "rented"],
    ["PUBLISHED", "RENT", "reopened"],
  ])(
    "sets %s on a %s listing and answers done=%s",
    async (status, listingType, done) => {
      setStatus.mockResolvedValue({ id: "prop_1", status });

      const state = await changeListingStatus(
        initialListingStatusState,
        statusForm(status, { listingType }),
      );

      expect(state).toEqual({ done });
      expect(setStatus).toHaveBeenCalledExactlyOnceWith({
        id: "prop_1",
        status,
      });
    },
  );

  it("refreshes the cached pages and doesn't redirect (it would hang the button)", async () => {
    setStatus.mockResolvedValue({ id: "prop_1", status: "RESERVED" });

    await changeListingStatus(
      initialListingStatusState,
      statusForm("RESERVED"),
    );

    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("calls nothing without a listing id", async () => {
    const state = await changeListingStatus(
      initialListingStatusState,
      statusForm("RESERVED", { propertyId: " " }),
    );

    expect(setStatus).not.toHaveBeenCalled();
    expect(state.error).toMatch(/isn't yours/);
  });

  it("calls nothing for a status the owner can't choose", async () => {
    for (const status of ["DRAFT", "SOLD", ""]) {
      const state = await changeListingStatus(
        initialListingStatusState,
        statusForm(status),
      );
      expect(state.error).toBe(
        "The status couldn't be changed. Please try again.",
      );
    }
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("says so when the listing is gone or someone else's", async () => {
    for (const code of ["NOT_FOUND", "FORBIDDEN"] as const) {
      setStatus.mockRejectedValueOnce(new TRPCError({ code }));
      const state = await changeListingStatus(
        initialListingStatusState,
        statusForm("CLOSED"),
      );
      expect(state.error).toMatch(/isn't yours/);
    }
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("says so when the status changed meanwhile (another tab), and refreshes the page", async () => {
    setStatus.mockRejectedValue(new TRPCError({ code: "CONFLICT" }));

    const state = await changeListingStatus(
      initialListingStatusState,
      statusForm("RESERVED"),
    );

    expect(state).toEqual({
      error: expect.stringMatching(/changed in the meantime/) as string,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sends a signed-out user to the login and back to My listings", async () => {
    setStatus.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));

    await expect(
      changeListingStatus(initialListingStatusState, statusForm("CLOSED")),
    ).rejects.toThrow("REDIRECT /login?callbackUrl=%2Fmy-listings");
  });

  it("asks to try again when something else fails, without refreshing", async () => {
    setStatus.mockRejectedValue(new Error("db down"));

    const state = await changeListingStatus(
      initialListingStatusState,
      statusForm("CLOSED"),
    );

    expect(state.error).toBe(
      "The status couldn't be changed. Please try again.",
    );
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
