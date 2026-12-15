import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import {
  describeDeleteAccountFailure,
  GENERIC_ERROR,
  isAccountDeletedNotice,
  isDeleteConfirmed,
  PHOTOS_ERROR,
} from "~/app/_lib/delete-account";

function formWith(confirm?: string | Blob): FormData {
  const form = new FormData();
  if (confirm !== undefined) form.set("confirm", confirm);
  return form;
}

describe("isDeleteConfirmed", () => {
  it("is true only when the box is ticked", () => {
    expect(isDeleteConfirmed(formWith("on"))).toBe(true);
  });

  it("is false when the box is missing, has another value or is a file", () => {
    expect(isDeleteConfirmed(formWith())).toBe(false);
    expect(isDeleteConfirmed(formWith(""))).toBe(false);
    expect(isDeleteConfirmed(formWith("true"))).toBe(false);
    expect(isDeleteConfirmed(formWith(new Blob(["on"])))).toBe(false);
  });
});

describe("describeDeleteAccountFailure", () => {
  it("treats a missing session as signed out", () => {
    expect(
      describeDeleteAccountFailure(new TRPCError({ code: "UNAUTHORIZED" })),
    ).toEqual({ kind: "signedOut" });
  });

  it("asks to retry when the photos couldn't be deleted", () => {
    expect(
      describeDeleteAccountFailure(
        new TRPCError({ code: "SERVICE_UNAVAILABLE" }),
      ),
    ).toEqual({ kind: "retry", message: PHOTOS_ERROR });
  });

  it("gives a generic retry for any other error", () => {
    for (const error of [
      new TRPCError({ code: "INTERNAL_SERVER_ERROR" }),
      new TRPCError({ code: "BAD_REQUEST" }),
      new Error("network"),
      "unknown",
    ]) {
      expect(describeDeleteAccountFailure(error)).toEqual({
        kind: "retry",
        message: GENERIC_ERROR,
      });
    }
  });
});

describe("isAccountDeletedNotice", () => {
  it("is shown only with account=deleted", () => {
    expect(isAccountDeletedNotice({ account: "deleted" })).toBe(true);
    expect(isAccountDeletedNotice({})).toBe(false);
    expect(isAccountDeletedNotice({ account: "other" })).toBe(false);
    expect(isAccountDeletedNotice({ account: ["deleted", "deleted"] })).toBe(
      false,
    );
  });
});
