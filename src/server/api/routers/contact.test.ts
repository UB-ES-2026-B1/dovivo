import { type TRPCError } from "@trpc/server";
import { type Session } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { createCaller } from "~/server/api/root";
import { type AppPrismaClient } from "~/server/db-omit";
import { getEmailSender, type EmailSender } from "~/server/services/email";
import {
  CONTACT_PER_IP_LIMIT,
  contactRateLimiter,
} from "~/server/services/rate-limit";

const config = vi.hoisted(() => ({
  CONTACT_EMAIL: undefined as string | undefined,
}));
vi.mock("~/env", () => ({ env: config }));
vi.mock("~/server/services/email", () => ({ getEmailSender: vi.fn() }));

const create = vi.fn().mockResolvedValue({ id: "contact_1" });
const send = vi.fn<EmailSender["send"]>();
const makeCaller = (
  clientIp: string | null = "192.0.2.1",
  session: Session | null = null,
) =>
  createCaller({
    db: { contactMessage: { create } } as unknown as AppPrismaClient,
    session,
    clientIp,
    headers: new Headers(),
  }).contact;

const input = {
  name: "Ada & Jo",
  email: "ada@example.com",
  subject: "Help\r\nwith <rent>",
  message: "Our <question>\nabout a listing.",
};
const saved = { id: "contact_1" };

beforeEach(() => {
  vi.clearAllMocks();
  contactRateLimiter.reset();
  config.CONTACT_EMAIL = "team@example.com";
  vi.mocked(getEmailSender).mockReturnValue({ send });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("contact.send", () => {
  it("saves an OPEN visitor message before emailing the team with replyTo", async () => {
    const submitted = {
      ...input,
      name: ` ${input.name} `,
      email: ` ${input.email} `,
      userId: "forged",
      status: "CLOSED",
    };
    await expect(makeCaller().send(submitted)).resolves.toEqual(saved);
    expect(create).toHaveBeenCalledWith({
      data: { ...input, userId: null, status: "OPEN" },
      select: { id: true },
    });
    expect(create).toHaveBeenCalledBefore(send);
    const [email] = send.mock.calls[0]!;
    expect(email.to).toBe("team@example.com");
    expect(email.replyTo).toBe(input.email);
    expect(email.subject).toBe("[dovivo] Help with <rent>");
    expect(email.text).toContain(input.message);
    expect(email.html).toContain("Ada &amp; Jo");
    expect(email.html).toContain("&lt;rent&gt;");
    expect(email.html).toContain("Our &lt;question&gt;\nabout a listing.");
  });

  it("uses only the session userId", async () => {
    const submitted = { ...input, userId: "other_user" };
    await makeCaller("192.0.2.1", {
      user: { id: "session_user", role: "USER" },
      expires: new Date(Date.now() + 60_000).toISOString(),
    }).send(submitted);
    expect(create).toHaveBeenCalledWith({
      data: { ...input, userId: "session_user", status: "OPEN" },
      select: { id: true },
    });
  });

  it("returns BAD_REQUEST with errors for each invalid field", async () => {
    const error: unknown = await makeCaller()
      .send({ name: " ", email: "invalid", subject: " ", message: " " })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "BAD_REQUEST" });
    const cause = (error as TRPCError).cause;
    expect(cause).toBeInstanceOf(ZodError);
    expect(
      Object.keys((cause as ZodError).flatten().fieldErrors).sort(),
    ).toEqual(["email", "message", "name", "subject"]);
    expect(create).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["CONTACT_EMAIL", "SMTP", "delivery"])(
    "keeps the saved message on %s failure",
    async (failure) => {
      if (failure === "CONTACT_EMAIL") config.CONTACT_EMAIL = undefined;
      if (failure === "SMTP") vi.mocked(getEmailSender).mockReturnValue(null);
      if (failure === "delivery")
        send.mockRejectedValueOnce(new Error("delivery failed"));
      await expect(makeCaller().send(input)).resolves.toEqual(saved);
      expect(create).toHaveBeenCalledOnce();
      expect(send).toHaveBeenCalledTimes(failure === "delivery" ? 1 : 0);
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining(saved.id),
      );
    },
  );

  it("does not send email when persistence fails", async () => {
    create.mockRejectedValueOnce(new Error("DB unavailable"));
    await expect(makeCaller().send(input)).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("returns TOO_MANY_REQUESTS only for the exhausted IP", async () => {
    await Promise.all(
      Array.from({ length: CONTACT_PER_IP_LIMIT }, () =>
        makeCaller().send(input),
      ),
    );
    await expect(makeCaller().send(input)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(create).toHaveBeenCalledTimes(CONTACT_PER_IP_LIMIT);
    expect(send).toHaveBeenCalledTimes(CONTACT_PER_IP_LIMIT);
    await expect(makeCaller("192.0.2.2").send(input)).resolves.toEqual(saved);
  });

  it("skips the IP limit when the IP is unknown", async () => {
    await Promise.all(
      Array.from({ length: CONTACT_PER_IP_LIMIT + 1 }, () =>
        makeCaller(null).send(input),
      ),
    );
    expect(create).toHaveBeenCalledTimes(CONTACT_PER_IP_LIMIT + 1);
  });
});
