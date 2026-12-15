import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { toSavedSearchFormValues } from "~/app/_lib/saved-searches";

const { savedSearch, revalidatePath } = vi.hoisted(() => ({
  savedSearch: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  revalidatePath: vi.fn(),
}));
vi.mock("~/trpc/server", () => ({ api: { savedSearch } }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const { saveSearch, updateSavedSearch, setAlerts, deleteSavedSearch } =
  await import("./actions");

function formOf(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

const unauthorized = () => new TRPCError({ code: "UNAUTHORIZED" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("saveSearch", () => {
  const initial = { name: "", alertsEnabled: true };
  const form = {
    name: "Reus",
    alertsEnabled: "on",
    search: "city=Reus&operation=rent&sort=price-asc",
  };

  it("saves the filters of the search without the order", async () => {
    expect(await saveSearch(initial, formOf(form))).toEqual({
      name: "Reus",
      alertsEnabled: true,
      saved: true,
    });
    expect(savedSearch.create).toHaveBeenCalledWith({
      name: "Reus",
      filters: { city: "Reus", listingType: "RENT" },
      alertsEnabled: true,
    });
  });

  it("asks for a name and keeps the alerts choice", async () => {
    const state = await saveSearch(
      initial,
      formOf({ name: " ", search: form.search }),
    );
    expect(state).toMatchObject({ alertsEnabled: false });
    expect(state.nameErrors).toHaveLength(1);
    expect(savedSearch.create).not.toHaveBeenCalled();
  });

  it("never saves a search without filters", async () => {
    const state = await saveSearch(initial, formOf({ name: "x", search: "" }));
    expect(state.formError).toBeDefined();
    expect(savedSearch.create).not.toHaveBeenCalled();
  });

  it.each([
    ["bedrooms=0", "no filters"],
    ["minPrice=0&minArea=0&bathrooms=0", "no filters"],
    ["minPrice=900&maxPrice=500", "Maximum price"],
    ["minArea=90&maxArea=50", "Maximum area"],
  ])("rejects an ineffective alert for %s", async (search, message) => {
    const state = await saveSearch(initial, formOf({ ...form, search }));
    expect(state.formError).toContain(message);
    expect(savedSearch.create).not.toHaveBeenCalled();
  });

  it("keeps effective filters alongside a zero minimum", async () => {
    await saveSearch(
      initial,
      formOf({ ...form, search: "city=Vic&bedrooms=0" }),
    );
    expect(savedSearch.create).toHaveBeenCalledWith({
      name: form.name,
      filters: { city: "Vic" },
      alertsEnabled: true,
    });
  });

  it("shows the API's message at the limit", async () => {
    savedSearch.create.mockRejectedValue(
      new TRPCError({ code: "BAD_REQUEST", message: "You can save up to 20." }),
    );
    expect(await saveSearch(initial, formOf(form))).toMatchObject({
      formError: "You can save up to 20.",
      limitReached: true,
    });
  });

  it("doesn't take a validation error for the limit", async () => {
    savedSearch.create.mockRejectedValue(
      new TRPCError({ code: "BAD_REQUEST", cause: new z.ZodError([]) }),
    );
    const state = await saveSearch(initial, formOf(form));
    expect(state.limitReached).toBeUndefined();
    expect(state.formError).toMatch(/something went wrong/i);
  });

  it("keeps the search if the session is gone", async () => {
    savedSearch.create.mockRejectedValue(unauthorized());
    await expect(saveSearch(initial, formOf(form))).rejects.toThrow(
      `REDIRECT /login?callbackUrl=${encodeURIComponent(
        "/saved-searches/new?city=Reus&operation=rent",
      )}`,
    );
  });
});

describe("updateSavedSearch", () => {
  const initial = {
    values: toSavedSearchFormValues({
      name: "Old",
      alertsEnabled: true,
      filters: null,
    }),
  };

  it("saves everything and goes back to the list", async () => {
    await expect(
      updateSavedSearch(
        initial,
        formOf({ id: "s1", name: "New", city: "Vic" }),
      ),
    ).rejects.toThrow("REDIRECT /saved-searches?done=updated");
    expect(savedSearch.update).toHaveBeenCalledWith({
      id: "s1",
      name: "New",
      filters: { city: "Vic" },
      alertsEnabled: false,
    });
  });

  it("keeps what was typed when it fails", async () => {
    savedSearch.update.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));
    const state = await updateSavedSearch(
      initial,
      formOf({ id: "s1", name: "New", city: "Vic" }),
    );
    expect(state.formError).toMatch(/doesn't exist/);
    expect(state.values).toMatchObject({ name: "New", city: "Vic" });
  });
});

describe("setAlerts", () => {
  it("sends only the alerts, so the filters are not touched", async () => {
    const off = await setAlerts({}, formOf({ id: "s1", alerts: "off" }));
    expect(savedSearch.update).toHaveBeenLastCalledWith({
      id: "s1",
      alertsEnabled: false,
    });
    expect(off.message).toMatch(/paused/i);
    const on = await setAlerts({}, formOf({ id: "s1", alerts: "on" }));
    expect(on.message).toMatch(/from now on/i);
  });

  it("says when it fails", async () => {
    savedSearch.update.mockRejectedValue(new Error("db down"));
    const state = await setAlerts({}, formOf({ id: "s1", alerts: "on" }));
    expect(state).toEqual({ error: expect.any(String) as string });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("deleteSavedSearch", () => {
  it("goes back to the list, also if it was already deleted", async () => {
    const done = "REDIRECT /saved-searches?done=deleted";
    await expect(deleteSavedSearch({}, formOf({ id: "s1" }))).rejects.toThrow(
      done,
    );
    savedSearch.delete.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));
    await expect(deleteSavedSearch({}, formOf({ id: "s1" }))).rejects.toThrow(
      done,
    );
  });

  it("stays on the page with an error when it fails", async () => {
    savedSearch.delete.mockRejectedValue(new Error("db down"));
    const state = await deleteSavedSearch({}, formOf({ id: "s1" }));
    expect(state.error).toMatch(/couldn't be deleted/);
  });
});
