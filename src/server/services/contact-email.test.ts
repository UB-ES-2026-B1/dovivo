import { describe, expect, it } from "vitest";

import { contactEmail } from "~/server/services/contact-email";

const input = {
  name: "Ana García",
  email: "ana@example.com",
  subject: "Problem with my listing",
  message: "Hello,\nI can't upload photos.",
};

describe("contactEmail", () => {
  const message = contactEmail("team@dovivo.test", input);

  it("goes to the team, with the sender as Reply-To", () => {
    expect(message.to).toBe("team@dovivo.test");
    expect(message.replyTo).toBe("ana@example.com");
    expect(message.subject).toBe("[dovivo] Problem with my listing");
  });

  it("shows the sender, the subject and the message in the HTML", () => {
    expect(message.html).toContain("New message from the contact form");
    expect(message.html).toContain("Ana García");
    expect(message.html).toContain("Problem with my listing");
    expect(message.html).toContain("Hello,\nI can&#39;t upload photos.");
  });

  it("has a reply button that answers the sender with the subject", () => {
    expect(message.html).toContain(
      'href="mailto:ana@example.com?subject=Re%3A%20Problem%20with%20my%20listing"',
    );
    expect(message.html).toContain("Reply to Ana García");
  });

  it("has everything in the plain-text version", () => {
    expect(message.text).toContain("From: Ana García <ana@example.com>");
    expect(message.text).toContain("Subject: Problem with my listing");
    expect(message.text).toContain("Hello,\nI can't upload photos.");
  });

  it("escapes what the user typed so it can't add HTML", () => {
    const odd = contactEmail("team@dovivo.test", {
      ...input,
      name: '<b>Ana</b>"',
      subject: "<script>x</script>",
      message: '<img src=x onerror="alert(1)">',
    });
    expect(odd.html).not.toContain("<b>Ana</b>");
    expect(odd.html).not.toContain("<script>");
    expect(odd.html).not.toContain("<img");
    expect(odd.html).toContain("&lt;b&gt;Ana&lt;/b&gt;&quot;");
  });

  it("keeps a subject with line breaks on one line", () => {
    const odd = contactEmail("team@dovivo.test", {
      ...input,
      subject: "Line one\nBcc: x@evil.test",
    });
    expect(odd.subject).toBe("[dovivo] Line one Bcc: x@evil.test");
    expect(odd.html).toContain(
      "subject=Re%3A%20Line%20one%20Bcc%3A%20x%40evil.test",
    );
  });
});
