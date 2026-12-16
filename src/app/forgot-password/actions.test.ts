import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  GENERIC_ERROR,
  TOO_MANY_REQUESTS_ERROR,
} from "~/app/_lib/password-recovery";
import { initialForgotPasswordState } from "~/app/forgot-password/form-state";

const { forgotPassword } = vi.hoisted(() => ({ forgotPassword: vi.fn() }));

vi.mock("~/trpc/server", () => ({ api: { auth: { forgotPassword } } }));

const { requestResetLink } = await import("./actions");

function formWith(email: string): FormData {
  const form = new FormData();
  form.set("email", email);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("requestResetLink", () => {
  it("asks for a link and shows the confirmation", async () => {
    forgotPassword.mockResolvedValue({ ok: true });

    const state = await requestResetLink(
      initialForgotPasswordState,
      formWith(" Ana@Example.com "),
    );

    expect(forgotPassword).toHaveBeenCalledWith({ email: "ana@example.com" });
    expect(state.sentTo).toBe("ana@example.com");
    expect(state.formError).toBeUndefined();
  });

  it("calls nothing when the email is wrong, and keeps what was typed", async () => {
    const state = await requestResetLink(
      initialForgotPasswordState,
      formWith("ana@"),
    );

    expect(forgotPassword).not.toHaveBeenCalled();
    expect(state.email).toBe("ana@");
    expect(state.fieldErrors).toHaveProperty("email");
    expect(state.sentTo).toBeUndefined();
  });

  it("asks to wait when there are too many requests", async () => {
    forgotPassword.mockRejectedValue(
      new TRPCError({ code: "TOO_MANY_REQUESTS" }),
    );

    const state = await requestResetLink(
      initialForgotPasswordState,
      formWith("ana@example.com"),
    );

    expect(state).toEqual({
      email: "ana@example.com",
      formError: TOO_MANY_REQUESTS_ERROR,
    });
  });

  it("shows a generic error and doesn't log the address", async () => {
    forgotPassword.mockRejectedValue(new Error("boom ana@example.com"));

    const state = await requestResetLink(
      initialForgotPasswordState,
      formWith("ana@example.com"),
    );

    expect(state.formError).toBe(GENERIC_ERROR);
    expect(state.sentTo).toBeUndefined();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      "ana@example.com",
    );
  });
});
