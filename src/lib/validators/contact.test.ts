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

  it.each(Object.keys(atLimits) as (keyof typeof atLimits)[])(
    "rejects an oversized %s",
    (field) => {
      expect(
        sendContactSchema.safeParse({
          ...atLimits,
          [field]: "a" + atLimits[field],
        }).success,
      ).toBe(false);
    },
  );
});
