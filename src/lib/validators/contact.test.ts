import { describe, expect, it } from "vitest";

import { sendContactSchema } from "./contact";

describe("sendContactSchema", () => {
  const atLimits = {
    name: "N".repeat(100),
    email: `${"a".repeat(64)}@${("b".repeat(62) + ".").repeat(2)}${"c".repeat(59)}.net`,
    subject: "S".repeat(150),
    message: "M".repeat(5000),
  };

  it("trims all fields before applying the length limits", () => {
    const padded = Object.fromEntries(
      Object.entries(atLimits).map(([field, value]) => [field, ` ${value} `]),
    );
    expect(sendContactSchema.parse(padded)).toEqual(atLimits);
  });

  it.each([
    ["name", "Your name must be 100 characters or fewer."],
    ["email", "Your email address must be 254 characters or fewer."],
    ["subject", "The subject must be 150 characters or fewer."],
    ["message", "Your message must be 5000 characters or fewer."],
  ] as const)("rejects an oversized %s", (field, message) => {
    const result = sendContactSchema.safeParse({
      ...atLimits,
      [field]: "a" + atLimits[field],
    });
    expect(result.error?.flatten().fieldErrors[field]).toContain(message);
  });
});
