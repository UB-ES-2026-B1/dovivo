import { describe, expect, it } from "vitest";

import { RESET_LINK_TTL_MINUTES } from "~/lib/validators/auth";
import { passwordResetEmail } from "~/server/services/password-reset-email";

const LINK = "https://dovivo.test/reset-password?token=abc_DEF-123";

describe("passwordResetEmail", () => {
  const message = passwordResetEmail(
    "ana@example.com",
    "https://dovivo.test",
    "abc_DEF-123",
  );

  it("goes to the user with a clear subject", () => {
    expect(message.to).toBe("ana@example.com");
    expect(message.subject).toBe("Reset your dovivo password");
  });

  it("has the link as a button and as plain text in the HTML", () => {
    const hrefs = message.html.match(/href="[^"]+"/g);
    expect(hrefs).toEqual([`href="${LINK}"`, `href="${LINK}"`]);
    expect(message.html).toContain(`>${LINK}</a>`);
    expect(message.html).toContain("Choose a new password");
  });

  it("has the link and the expiry in the plain-text version", () => {
    expect(message.text).toContain(`Choose a new password: ${LINK}`);
    expect(message.text).toContain(
      `expires in ${RESET_LINK_TTL_MINUTES} minutes`,
    );
  });

  it("escapes the token so it can't break the HTML", () => {
    const odd = passwordResetEmail("a@b.c", "https://dovivo.test", 'x"<y>&');
    expect(odd.html).not.toContain('x"<y>');
    expect(odd.html).toContain("token=x%22%3Cy%3E%26");
  });
});
