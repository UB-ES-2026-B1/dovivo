import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toPreferenceFormValues } from "~/app/_lib/preferences";

const { set, revalidatePath } = vi.hoisted(() => ({
  set: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("~/trpc/server", () => ({ api: { preference: { set } } }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const { savePreferences } = await import("./actions");

const initial = { values: toPreferenceFormValues({}) };

function formOf(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

describe("savePreferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    set.mockImplementation(async (input: object) => input);
  });

  it("saves the form and refreshes the listing pages", async () => {
    const state = await savePreferences(
      initial,
      formOf({ maxPrice: "1.200", city: "Reus" }),
    );
    expect(set).toHaveBeenCalledWith({
      propertyTypes: [],
      maxPriceCents: 120_000,
      city: "Reus",
    });
    expect(state.message).toBe("Preferences saved.");
    expect(state.values).toMatchObject({ maxPrice: "1200", city: "Reus" });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("clears everything with the clear button, whatever the fields say", async () => {
    const state = await savePreferences(
      initial,
      formOf({ intent: "clear", city: "Reus", maxPrice: "abc" }),
    );
    expect(set).toHaveBeenCalledWith({ propertyTypes: [] });
    expect(state).toEqual({
      values: toPreferenceFormValues({}),
      message: "Preferences cleared.",
    });
  });

  it("doesn't save anything while a field is wrong", async () => {
    const state = await savePreferences(
      initial,
      formOf({ minPrice: "900", maxPrice: "500" }),
    );
    expect(set).not.toHaveBeenCalled();
    expect(state.fieldErrors).toHaveProperty("maxPrice");
    expect(state.values.minPrice).toBe("900");
  });

  it("sends to the login when the session is gone", async () => {
    set.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));
    await expect(savePreferences(initial, formOf({}))).rejects.toThrow(
      "REDIRECT /login?callbackUrl=/preferences",
    );
  });

  it("keeps what was typed if the API fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    set.mockRejectedValue(new Error("db down"));
    const state = await savePreferences(initial, formOf({ city: "Reus" }));
    expect(state.formError).toMatch(/something went wrong/i);
    expect(state.values.city).toBe("Reus");
    expect(revalidatePath).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
