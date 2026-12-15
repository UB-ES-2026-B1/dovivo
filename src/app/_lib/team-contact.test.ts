import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import {
  CONTACT_GENERIC_ERROR,
  CONTACT_TOO_MANY_ERROR,
  contactPrefill,
  contactSendError,
  firstInvalidField,
  readContactForm,
} from "~/app/_lib/team-contact";

function formWith(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

const valid = {
  name: "Ana",
  email: "ana@example.com",
  subject: "Problem with my listing",
  message: "I can't upload photos.",
};

describe("readContactForm", () => {
  it("returns the input trimmed, as the server expects it", () => {
    const result = readContactForm(
      formWith({
        name: "  Ana ",
        email: " ana@example.com ",
        subject: " Problem ",
        message: "\n Hello \n",
      }),
    );

    expect(result.input).toEqual({
      name: "Ana",
      email: "ana@example.com",
      subject: "Problem",
      message: "Hello",
    });
    expect(result.fieldErrors).toBeUndefined();
  });

  it("gives an error per field and keeps what was typed", () => {
    const result = readContactForm(
      formWith({ name: "   ", email: "ana@", subject: "", message: " " }),
    );

    expect(result.input).toBeUndefined();
    expect(result.values).toEqual({
      name: "   ",
      email: "ana@",
      subject: "",
      message: " ",
    });
    expect(result.fieldErrors).toEqual({
      name: ["Enter your name."],
      email: ["Enter a valid email address."],
      subject: ["Enter a subject."],
      message: ["Write a message."],
    });
  });

  it("treats missing fields and files as empty", () => {
    const form = formWith({ name: "Ana" });
    form.set("message", new Blob(["hi"]));

    const result = readContactForm(form);

    expect(result.values).toEqual({
      name: "Ana",
      email: "",
      subject: "",
      message: "",
    });
    expect(result.fieldErrors).not.toHaveProperty("name");
    expect(result.fieldErrors).toHaveProperty("message");
  });

  it("accepts the maximum lengths and refuses one more character", () => {
    const atLimit = readContactForm(
      formWith({
        ...valid,
        name: "a".repeat(100),
        subject: "s".repeat(150),
        message: "m".repeat(5000),
      }),
    );
    expect(atLimit.fieldErrors).toBeUndefined();

    const over = readContactForm(
      formWith({
        ...valid,
        name: "a".repeat(101),
        subject: "s".repeat(151),
        message: "m".repeat(5001),
      }),
    );
    expect(Object.keys(over.fieldErrors ?? {})).toEqual([
      "name",
      "subject",
      "message",
    ]);
  });

  it("counts the length without the spaces at the ends, like the server", () => {
    const result = readContactForm(
      formWith({ ...valid, message: `  ${"m".repeat(5000)}  ` }),
    );
    expect(result.fieldErrors).toBeUndefined();
  });
});

describe("contactPrefill", () => {
  it("fills in the account's name and email", () => {
    expect(contactPrefill({ name: "Ana", email: "ana@example.com" })).toEqual({
      name: "Ana",
      email: "ana@example.com",
      subject: "",
      message: "",
    });
  });

  it("leaves everything empty for a visitor or a missing name", () => {
    expect(contactPrefill(null)).toEqual({
      name: "",
      email: "",
      subject: "",
      message: "",
    });
    expect(contactPrefill({ name: null, email: "ana@example.com" }).name).toBe(
      "",
    );
  });
});

describe("contactSendError", () => {
  it("asks to wait when there are too many messages", () => {
    expect(contactSendError(new TRPCError({ code: "TOO_MANY_REQUESTS" }))).toBe(
      CONTACT_TOO_MANY_ERROR,
    );
  });

  it("shows a generic error for anything else, never the error's text", () => {
    expect(
      contactSendError(new TRPCError({ code: "INTERNAL_SERVER_ERROR" })),
    ).toBe(CONTACT_GENERIC_ERROR);
    expect(contactSendError(new Error("db down ana@example.com"))).toBe(
      CONTACT_GENERIC_ERROR,
    );
  });
});

describe("firstInvalidField", () => {
  it("returns the first field with an error in page order", () => {
    expect(
      firstInvalidField({ message: ["x"], email: ["y"], subject: [] }),
    ).toBe("email");
  });

  it("returns null when there are no errors", () => {
    expect(firstInvalidField(undefined)).toBeNull();
    expect(firstInvalidField({ name: [] })).toBeNull();
  });
});
