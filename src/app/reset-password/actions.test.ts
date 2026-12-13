import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  GENERIC_ERROR,
  PASSWORDS_DIFFERENT_ERROR,
} from "~/app/_lib/password-recovery";
import { initialResetPasswordState } from "~/app/reset-password/form-state";

const { resetPassword: apiResetPassword, redirect } = vi.hoisted(() => ({
  resetPassword: vi.fn(),
  // Like Next's `redirect`, it throws so the action stops there.
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));

vi.mock("~/trpc/server", () => ({
  api: { auth: { resetPassword: apiResetPassword } },
}));
vi.mock("next/navigation", () => ({ redirect }));

const { resetPassword } = await import("./actions");

function formWith(fields: Partial<Record<string, string>> = {}): FormData {
  const values = {
    token: "token-from-email",
    password: "new-secret-1",
    confirmPassword: "new-secret-1",
    ...fields,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) form.set(key, value);
  }
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("resetPassword", () => {
  it("saves the new password and opens the sign-in page", async () => {
    apiResetPassword.mockResolvedValue({ ok: true });

    await expect(
      resetPassword(initialResetPasswordState, formWith()),
    ).rejects.toThrow("REDIRECT /login?reset=1");

    expect(apiResetPassword).toHaveBeenCalledWith({
      token: "token-from-email",
      password: "new-secret-1",
    });
  });

  it("calls nothing when the passwords don't match", async () => {
    const state = await resetPassword(
      initialResetPasswordState,
      formWith({ confirmPassword: "something-else" }),
    );

    expect(apiResetPassword).not.toHaveBeenCalled();
    expect(state.fieldErrors?.confirmPassword).toEqual([
      PASSWORDS_DIFFERENT_ERROR,
    ]);
  });

  it("calls nothing when the token is missing, and offers a new link", async () => {
    const state = await resetPassword(
      initialResetPasswordState,
      formWith({ token: undefined }),
    );

    expect(apiResetPassword).not.toHaveBeenCalled();
    expect(state).toEqual({ invalidLink: true });
  });

  it("offers a new link when the API says the link is invalid or expired", async () => {
    apiResetPassword.mockRejectedValue(
      new TRPCError({
        code: "BAD_REQUEST",
        message: "Invalid or expired reset link.",
      }),
    );

    const state = await resetPassword(initialResetPasswordState, formWith());

    expect(state).toEqual({ invalidLink: true });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("shows a generic error and doesn't log the token", async () => {
    apiResetPassword.mockRejectedValue(new Error("db down token-from-email"));

    const state = await resetPassword(initialResetPasswordState, formWith());

    expect(state).toEqual({ formError: GENERIC_ERROR });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "token-from-email",
    );
  });
});
