import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import {
  describeResetFailure,
  GENERIC_ERROR,
  PASSWORDS_DIFFERENT_ERROR,
  readForgotPasswordForm,
  readResetPasswordForm,
  readResetToken,
  TOO_MANY_REQUESTS_ERROR,
} from "~/app/_lib/password-recovery";

function formOf(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

describe("readForgotPasswordForm", () => {
  it("normalises a valid email for the API and keeps what was typed", () => {
    const result = readForgotPasswordForm(
      formOf({ email: "  Ana@Example.COM " }),
    );

    expect(result.input).toEqual({ email: "ana@example.com" });
    expect(result.email).toBe("  Ana@Example.COM ");
    expect(result.fieldErrors).toBeUndefined();
  });

  it("rejects an empty or malformed email", () => {
    for (const email of ["", "   ", "ana", "ana@"]) {
      const result = readForgotPasswordForm(formOf({ email }));
      expect(result.input).toBeUndefined();
      expect(result.fieldErrors?.email?.length).toBeGreaterThan(0);
    }
  });

  it("treats a missing field as empty", () => {
    const result = readForgotPasswordForm(new FormData());

    expect(result.email).toBe("");
    expect(result.fieldErrors).toHaveProperty("email");
  });
});

describe("readResetPasswordForm", () => {
  const valid = {
    token: "abc_DEF-123",
    password: "new-secret-1",
    confirmPassword: "new-secret-1",
  };

  it("passes the token unchanged and the new password", () => {
    expect(readResetPasswordForm(formOf(valid))).toEqual({
      token: "abc_DEF-123",
      input: { token: "abc_DEF-123", password: "new-secret-1" },
    });
  });

  it("asks for the same password twice", () => {
    const result = readResetPasswordForm(
      formOf({ ...valid, confirmPassword: "new-secret-2" }),
    );

    expect(result.input).toBeUndefined();
    expect(result.fieldErrors).toEqual({
      confirmPassword: [PASSWORDS_DIFFERENT_ERROR],
    });
  });

  it("uses the sign-up rules for the new password", () => {
    const short = readResetPasswordForm(
      formOf({ ...valid, password: "short", confirmPassword: "short" }),
    );
    expect(short.fieldErrors?.password?.length).toBeGreaterThan(0);
    expect(short.fieldErrors?.confirmPassword).toBeUndefined();

    // 37 "é" = 74 bytes: over bcrypt's 72-byte limit although only 37 characters.
    const accented = "é".repeat(37);
    const tooLong = readResetPasswordForm(
      formOf({ ...valid, password: accented, confirmPassword: accented }),
    );
    expect(tooLong.fieldErrors?.password?.[0]).toMatch(/too long/);
  });

  it("reports both fields at once", () => {
    const result = readResetPasswordForm(
      formOf({ ...valid, password: "short", confirmPassword: "" }),
    );

    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual([
      "confirmPassword",
      "password",
    ]);
  });

  it("flags a token that can never work instead of showing field errors", () => {
    expect(readResetPasswordForm(formOf({ ...valid, token: "" }))).toEqual({
      token: "",
      invalidLink: true,
    });
    expect(
      readResetPasswordForm(formOf({ ...valid, token: "x".repeat(257) }))
        .invalidLink,
    ).toBe(true);
  });
});

describe("readResetToken", () => {
  it("returns the query parameter unchanged", () => {
    expect(readResetToken("a-B_c")).toBe("a-B_c");
  });

  it("uses the first value when the parameter is repeated", () => {
    expect(readResetToken(["first", "second"])).toBe("first");
  });

  it("returns null when there is no token", () => {
    expect(readResetToken(undefined)).toBeNull();
    expect(readResetToken("")).toBeNull();
    expect(readResetToken([])).toBeNull();
  });
});

describe("describeResetFailure", () => {
  it("offers a new link for an invalid or expired token", () => {
    const error = new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid or expired reset link.",
    });
    expect(describeResetFailure(error)).toEqual({ kind: "invalidLink" });
  });

  it("shows the server's password errors if the schemas ever drift apart", () => {
    const cause = new ZodError([
      {
        code: "custom",
        path: ["password"],
        message: "Password is too weak",
      },
    ]);
    const error = new TRPCError({ code: "BAD_REQUEST", cause });

    expect(describeResetFailure(error)).toEqual({
      kind: "fieldErrors",
      fieldErrors: { password: ["Password is too weak"] },
    });
  });

  it("treats a token the server's schema rejects as an invalid link", () => {
    const cause = new ZodError([
      { code: "custom", path: ["token"], message: "Too long" },
    ]);
    const error = new TRPCError({ code: "BAD_REQUEST", cause });

    expect(describeResetFailure(error)).toEqual({ kind: "invalidLink" });
  });

  it("asks to wait when there are too many requests", () => {
    const error = new TRPCError({ code: "TOO_MANY_REQUESTS" });
    expect(describeResetFailure(error)).toEqual({
      kind: "error",
      message: TOO_MANY_REQUESTS_ERROR,
    });
  });

  it("falls back to a generic message", () => {
    expect(describeResetFailure(new Error("db down"))).toEqual({
      kind: "error",
      message: GENERIC_ERROR,
    });
    expect(
      describeResetFailure(new TRPCError({ code: "INTERNAL_SERVER_ERROR" })),
    ).toEqual({ kind: "error", message: GENERIC_ERROR });
  });
});
