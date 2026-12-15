import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONFIRM_REQUIRED_ERROR,
  GENERIC_ERROR,
  PHOTOS_ERROR,
} from "~/app/_lib/delete-account";
import { initialDeleteAccountState } from "~/app/profile/delete-account-state";

const { deleteAccountApi, signOut } = vi.hoisted(() => ({
  deleteAccountApi: vi.fn(),
  // Like Auth.js' `signOut` with `redirectTo` in a server action, it ends with a redirect.
  signOut: vi.fn(({ redirectTo }: { redirectTo: string }) => {
    throw new Error(`SIGN OUT, REDIRECT ${redirectTo}`);
  }),
}));

vi.mock("~/trpc/server", () => ({
  api: { user: { deleteAccount: deleteAccountApi } },
}));
vi.mock("~/server/auth", () => ({ signOut }));

const { deleteAccount } = await import("./delete-account-actions");

function formWith(fields: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries({ confirm: "on", ...fields })) {
    form.set(key, value);
  }
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("deleteAccount", () => {
  it("doesn't call the API until the box is ticked", async () => {
    const form = new FormData();

    await expect(
      deleteAccount(initialDeleteAccountState, form),
    ).resolves.toEqual({ confirmError: CONFIRM_REQUIRED_ERROR });
    expect(deleteAccountApi).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("deletes the account, signs out and goes home with the notice (no JavaScript)", async () => {
    deleteAccountApi.mockResolvedValue({ ok: true });

    await expect(
      deleteAccount(initialDeleteAccountState, formWith()),
    ).rejects.toThrow("SIGN OUT, REDIRECT /?account=deleted");

    // Only the confirmation: the account always comes from the session.
    expect(deleteAccountApi).toHaveBeenCalledWith({ confirm: true });
  });

  it("lets the dialog finish on the client after deleting", async () => {
    deleteAccountApi.mockResolvedValue({ ok: true });

    await expect(
      deleteAccount(
        initialDeleteAccountState,
        formWith({ navigate: "client" }),
      ),
    ).resolves.toEqual({ done: "deleted" });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("shows the photos error and keeps the dialog open to retry", async () => {
    deleteAccountApi.mockRejectedValue(
      new TRPCError({ code: "SERVICE_UNAVAILABLE" }),
    );

    await expect(
      deleteAccount(
        initialDeleteAccountState,
        formWith({ navigate: "client" }),
      ),
    ).resolves.toEqual({ error: PHOTOS_ERROR });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("shows a generic error for anything else", async () => {
    deleteAccountApi.mockRejectedValue(new Error("database down"));

    await expect(
      deleteAccount(initialDeleteAccountState, formWith()),
    ).resolves.toEqual({ error: GENERIC_ERROR });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("goes home as a visitor, without the notice, when there's no session any more", async () => {
    // E.g. the second of two submits without JavaScript: the first one already deleted it.
    deleteAccountApi.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));

    await expect(
      deleteAccount(initialDeleteAccountState, formWith()),
    ).rejects.toThrow("SIGN OUT, REDIRECT /");
    expect(signOut).toHaveBeenCalledWith({ redirectTo: "/" });
  });

  it("tells the dialog when there's no session any more", async () => {
    deleteAccountApi.mockRejectedValue(new TRPCError({ code: "UNAUTHORIZED" }));

    await expect(
      deleteAccount(
        initialDeleteAccountState,
        formWith({ navigate: "client" }),
      ),
    ).resolves.toEqual({ done: "signedOut" });
    expect(signOut).not.toHaveBeenCalled();
  });
});
