import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { emptyPropertyFormValues } from "~/app/_lib/property-form";
import { initialDeleteListingState } from "~/app/my-listings/form-state";

const { update, remove, redirect, revalidatePath } = vi.hoisted(() => ({
  update: vi.fn(),
  remove: vi.fn(),
  revalidatePath: vi.fn(),
  // Like Next's `redirect`, it throws so the action stops there.
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));

vi.mock("~/trpc/server", () => ({
  api: { property: { update, delete: remove } },
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ revalidatePath }));

const { deleteListing, updateListing } = await import("./actions");

const initialEditState = { values: emptyPropertyFormValues };

function editForm(extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = {
    propertyId: "prop_1",
    title: "Bright flat near the beach",
    listingType: "RENT",
    propertyType: "APARTMENT",
    price: "1200",
    address: "Carrer de Mallorca 120",
    city: "Barcelona",
    province: "Barcelona",
    description: "A bright flat with a balcony, close to the beach.",
    ...extra,
  };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

function deleteForm(propertyId = "prop_1"): FormData {
  const form = new FormData();
  form.set("propertyId", propertyId);
  return form;
}

/** The form inside the dialog on "My listings": the client navigates after the delete. */
function dialogDeleteForm(propertyId = "prop_1"): FormData {
  const form = deleteForm(propertyId);
  form.set("navigate", "client");
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("updateListing", () => {
  it("replaces the listing and goes back to My listings", async () => {
    update.mockResolvedValue({ id: "prop_1" });

    await expect(updateListing(initialEditState, editForm())).rejects.toThrow(
      "REDIRECT /my-listings?done=updated",
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "prop_1",
        priceCents: 120_000,
        // Emptied in the form: sent empty, so the server clears it.
        floor: "",
        hasParking: false,
      }),
    );
  });

  it("refreshes the cached pages before going back", async () => {
    update.mockResolvedValue({ id: "prop_1" });

    await expect(updateListing(initialEditState, editForm())).rejects.toThrow(
      "REDIRECT",
    );

    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(revalidatePath.mock.invocationCallOrder[0]).toBeLessThan(
      redirect.mock.invocationCallOrder[0]!,
    );
  });

  it("refreshes nothing when the save fails", async () => {
    update.mockRejectedValue(new Error("db down"));

    await updateListing(initialEditState, editForm());

    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("calls nothing when a field is wrong, and keeps what was typed", async () => {
    const state = await updateListing(
      initialEditState,
      editForm({ price: "", title: "Flat" }),
    );

    expect(update).not.toHaveBeenCalled();
    expect(state.values.title).toBe("Flat");
    expect(state.fieldErrors?.price).toEqual(["This field is required"]);
    expect(state.fieldErrors?.title).toBeDefined();
  });

  it("calls nothing without a listing id", async () => {
    const form = editForm();
    form.delete("propertyId");

    const state = await updateListing(initialEditState, form);

    expect(update).not.toHaveBeenCalled();
    expect(state.formError).toMatch(/isn't yours/);
  });

  it("says so when the listing is gone or someone else's", async () => {
    for (const code of ["NOT_FOUND", "FORBIDDEN"] as const) {
      update.mockRejectedValueOnce(new TRPCError({ code }));
      const state = await updateListing(initialEditState, editForm());
      expect(state.formError).toMatch(/isn't yours/);
      expect(state.values.title).toBe("Bright flat near the beach");
    }
  });

  it("sends a signed-out user to the login and back to the edit page", async () => {
    update.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));

    await expect(updateListing(initialEditState, editForm())).rejects.toThrow(
      "REDIRECT /login?callbackUrl=%2Fmy-listings%2Fprop_1%2Fedit",
    );
  });

  it("shows the server's field errors", async () => {
    const cause = new ZodError([
      {
        code: "too_small",
        minimum: 1,
        inclusive: false,
        type: "number",
        path: ["priceCents"],
        message: "Number must be greater than 0",
      },
    ]);
    update.mockRejectedValue(new TRPCError({ code: "BAD_REQUEST", cause }));

    const state = await updateListing(initialEditState, editForm());

    expect(state.fieldErrors?.price).toEqual(["Number must be greater than 0"]);
  });

  it("shows a generic error when something else fails", async () => {
    update.mockRejectedValue(new Error("db down"));

    const state = await updateListing(initialEditState, editForm());

    expect(state.formError).toBe("Something went wrong. Please try again.");
  });
});

describe("deleteListing", () => {
  it("deletes the listing and goes back to My listings", async () => {
    remove.mockResolvedValue({ id: "prop_1" });

    await expect(
      deleteListing(initialDeleteListingState, deleteForm()),
    ).rejects.toThrow("REDIRECT /my-listings?done=deleted");
    expect(remove).toHaveBeenCalledWith({ id: "prop_1" });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(revalidatePath.mock.invocationCallOrder[0]).toBeLessThan(
      redirect.mock.invocationCallOrder[0]!,
    );
  });

  it("treats a listing already deleted as done", async () => {
    remove.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));

    await expect(
      deleteListing(initialDeleteListingState, deleteForm()),
    ).rejects.toThrow("REDIRECT /my-listings?done=deleted");
  });

  it("refuses someone else's listing", async () => {
    remove.mockRejectedValue(new TRPCError({ code: "FORBIDDEN" }));

    const state = await deleteListing(initialDeleteListingState, deleteForm());

    expect(state.error).toMatch(/isn't yours/);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("calls nothing without a listing id", async () => {
    const state = await deleteListing(
      initialDeleteListingState,
      deleteForm(" "),
    );

    expect(remove).not.toHaveBeenCalled();
    expect(state.error).toMatch(/isn't yours/);
  });

  it("sends a signed-out user to the login", async () => {
    remove.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));

    await expect(
      deleteListing(initialDeleteListingState, deleteForm()),
    ).rejects.toThrow("REDIRECT /login?callbackUrl=%2Fmy-listings");
  });

  it("asks to try again when something else fails", async () => {
    remove.mockRejectedValue(new Error("db down"));

    const state = await deleteListing(initialDeleteListingState, deleteForm());

    expect(state.error).toBe(
      "The listing couldn't be deleted. Please try again.",
    );
  });

  describe("from the dialog (navigate=client)", () => {
    it("deletes and leaves the navigation and the refresh to the client", async () => {
      remove.mockResolvedValue({ id: "prop_1" });

      const state = await deleteListing(
        initialDeleteListingState,
        dialogDeleteForm(),
      );

      expect(state).toEqual({ deleted: true });
      expect(remove).toHaveBeenCalledWith({ id: "prop_1" });
      expect(redirect).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it("treats a listing already deleted as done", async () => {
      remove.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));

      const state = await deleteListing(
        initialDeleteListingState,
        dialogDeleteForm(),
      );

      expect(state).toEqual({ deleted: true });
      expect(redirect).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it("refuses someone else's listing", async () => {
      remove.mockRejectedValue(new TRPCError({ code: "FORBIDDEN" }));

      const state = await deleteListing(
        initialDeleteListingState,
        dialogDeleteForm(),
      );

      expect(state.error).toMatch(/isn't yours/);
      expect(state.deleted).toBeUndefined();
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it("calls nothing without a listing id", async () => {
      const state = await deleteListing(
        initialDeleteListingState,
        dialogDeleteForm(" "),
      );

      expect(remove).not.toHaveBeenCalled();
      expect(state.error).toMatch(/isn't yours/);
      expect(state.deleted).toBeUndefined();
    });

    it("still sends a signed-out user to the login", async () => {
      remove.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));

      await expect(
        deleteListing(initialDeleteListingState, dialogDeleteForm()),
      ).rejects.toThrow("REDIRECT /login?callbackUrl=%2Fmy-listings");
    });

    it("asks to try again when something else fails", async () => {
      remove.mockRejectedValue(new Error("db down"));

      const state = await deleteListing(
        initialDeleteListingState,
        dialogDeleteForm(),
      );

      expect(state.error).toBe(
        "The listing couldn't be deleted. Please try again.",
      );
      expect(state.deleted).toBeUndefined();
      expect(revalidatePath).not.toHaveBeenCalled();
    });
  });
});
