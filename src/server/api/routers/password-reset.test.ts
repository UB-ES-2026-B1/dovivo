import { createHash } from "node:crypto";
import { getRounds } from "bcryptjs";
import type * as nextServer from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCaller } from "~/server/api/root";
import { createAuthorize } from "~/server/auth/callbacks";
import { type AppPrismaClient } from "~/server/db-omit";
import { BCRYPT_COST, hashPassword } from "~/server/services/auth";
import { type EmailSender, getEmailSender } from "~/server/services/email";
import {
  FORGOT_PASSWORD_PER_EMAIL_LIMIT,
  FORGOT_PASSWORD_PER_IP_LIMIT,
  forgotPasswordLimiters,
  SIGN_IN_PER_EMAIL_LIMIT,
  SIGN_IN_PER_IP_LIMIT,
  signInLimiters,
} from "~/server/services/rate-limit";

const afterResponse = vi.hoisted(() =>
  vi.fn<(task: () => Promise<void>) => void>(),
);
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof nextServer>()),
  after: afterResponse,
}));
vi.mock("~/server/services/email", () => ({
  getAppUrl: () => "https://dovivo.test",
  getEmailSender: vi.fn(),
}));

const tx = {
  $queryRaw: vi.fn(),
  passwordResetToken: {
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  user: { update: vi.fn() },
};
const findToken = vi.fn();
const findUser = vi.fn();
const db = {
  $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  passwordResetToken: { findUnique: findToken },
  user: { findUnique: findUser },
} as unknown as AppPrismaClient;
const caller = (clientIp: string | null = null) =>
  createCaller({ db, clientIp, headers: new Headers(), session: null }).auth;
const user = { id: "ada", email: "Ada@example.com" };
const email = "ada@example.com";
const send = vi.fn<EmailSender["send"]>();
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const invalidLink = {
  code: "BAD_REQUEST",
  message: "Invalid or expired reset link.",
};
const input = { token: "from-the-email", password: "my new password" };
const live = () => ({
  userId: user.id,
  expiresAt: new Date(Date.now() + 60_000),
});

beforeEach(() => {
  vi.resetAllMocks();
  forgotPasswordLimiters.perIp.reset();
  forgotPasswordLimiters.perEmail.reset();
  signInLimiters.perEmail.reset();
  signInLimiters.perIp.reset();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.mocked(getEmailSender).mockReturnValue({ send });
  tx.$queryRaw.mockResolvedValue([user]);
});
afterEach(() => vi.restoreAllMocks());

describe("auth.forgotPassword", () => {
  it("replaces previous links and stores only a 60-minute SHA-256 digest", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const tokens = new Set<string>();
      for (let i = 0; i < 2; i++) {
        expect(await caller().forgotPassword({ email })).toEqual({ ok: true });
        expect(send).toHaveBeenCalledTimes(i); // SMTP runs after the public response.
        await afterResponse.mock.calls[i]![0]();
        const [message] = send.mock.calls[i]!;
        expect(message.to).toBe(user.email);
        const link =
          /https:\/\/dovivo\.test\/reset-password\?token=([A-Za-z0-9_-]+)\b/.exec(
            message.text,
          );
        expect(link).not.toBeNull();
        const token = link![1]!;
        expect(Buffer.from(token, "base64url").length).toBeGreaterThanOrEqual(
          32,
        );
        expect(message.html).toContain(`href="${link![0]}"`);
        tokens.add(token);
        expect(tx.passwordResetToken.deleteMany).toHaveBeenNthCalledWith(
          i + 1,
          { where: { userId: user.id } },
        );
        expect(
          tx.passwordResetToken.deleteMany.mock.invocationCallOrder[i],
        ).toBeLessThan(
          tx.passwordResetToken.create.mock.invocationCallOrder[i]!,
        );
        expect(tx.passwordResetToken.create).toHaveBeenNthCalledWith(i + 1, {
          data: {
            userId: user.id,
            tokenHash: sha256(token),
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
      }
      expect(tokens.size).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns the same confirmation for unknown, OAuth-only and blocked accounts", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    expect(await caller().forgotPassword({ email: ` ${user.email} ` })).toEqual(
      { ok: true },
    );
    // All three cases return no eligible row from this parameterized lookup.
    const [sql, value] = tx.$queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      string,
    ];
    expect(sql.join("?").replace(/\s+/g, " ")).toContain(
      'email = ?::citext AND "passwordHash" IS NOT NULL AND "blockedAt" IS NULL FOR UPDATE',
    );
    expect(value).toBe(email);
    expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
    expect(afterResponse).not.toHaveBeenCalled();
  });

  it.each(["missing SMTP", "failed send"])(
    "logs %s without exposing it in the response",
    async (reason) => {
      const log = vi
        .spyOn(console, reason === "missing SMTP" ? "warn" : "error")
        .mockImplementation(() => undefined);
      if (reason === "missing SMTP")
        vi.mocked(getEmailSender).mockReturnValue(null);
      else send.mockRejectedValue(new Error(`SMTP rejected ${email}`));
      expect(await caller().forgotPassword({ email })).toEqual({ ok: true });
      await afterResponse.mock.calls[0]![0]();
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(log.mock.calls)).not.toContain(email);
    },
  );

  it("limits a normalized email across IPs, even for an unknown account", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    for (let i = 0; i < FORGOT_PASSWORD_PER_EMAIL_LIMIT; i++) {
      await caller(`192.0.2.${i}`).forgotPassword({ email });
    }
    await expect(
      caller(null).forgotPassword({ email: ` ${user.email} ` }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(FORGOT_PASSWORD_PER_EMAIL_LIMIT);
  });

  it("limits requests across emails only for a trusted IP", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    const ip = "192.0.2.1";
    await Promise.all(
      Array.from({ length: FORGOT_PASSWORD_PER_IP_LIMIT }, (_, i) =>
        caller(ip).forgotPassword({ email: `user${i}@example.com` }),
      ),
    );
    await expect(caller(ip).forgotPassword({ email })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    await Promise.all(
      Array.from({ length: FORGOT_PASSWORD_PER_IP_LIMIT + 1 }, (_, i) =>
        caller(null).forgotPassword({ email: `other${i}@example.com` }),
      ),
    );
  });
});

describe("auth.resetPassword", () => {
  it("redeems the emailed token once and only the new password signs in", async () => {
    const oldPassword = "my old password";
    const account = {
      ...user,
      passwordHash: await hashPassword(oldPassword, 4),
    };
    const records = new Map<string, ReturnType<typeof live>>();
    tx.passwordResetToken.create.mockImplementation(
      ({
        data,
      }: {
        data: { tokenHash: string; userId: string; expiresAt: Date };
      }) => records.set(data.tokenHash, data),
    );
    findToken.mockImplementation(
      ({ where }: { where: { tokenHash: string } }) =>
        records.get(where.tokenHash) ?? null,
    );
    tx.passwordResetToken.deleteMany.mockImplementation(
      ({
        where,
      }: {
        where: { userId: string; tokenHash?: string; expiresAt?: { gt: Date } };
      }) => {
        let count = 0;
        for (const [hash, record] of records) {
          if (
            record.userId !== where.userId ||
            (where.tokenHash && where.tokenHash !== hash) ||
            (where.expiresAt && record.expiresAt <= where.expiresAt.gt)
          )
            continue;
          records.delete(hash);
          count++;
        }
        return { count };
      },
    );
    findUser.mockResolvedValue(account);
    const authorize = createAuthorize({
      db,
      limiters: signInLimiters,
      trustedProxyCount: 0,
    });
    const signIn = (password: string) =>
      authorize(
        { email: ` ${user.email} `, password },
        new Request("https://dovivo.test"),
      );
    expect(await signIn(oldPassword)).not.toBeNull();
    for (let i = 0; i < SIGN_IN_PER_EMAIL_LIMIT; i++) {
      expect(await signIn("wrong password")).toBeNull();
    }
    await expect(signIn(oldPassword)).rejects.toMatchObject({
      code: "rate_limited",
    });
    const limitedIp = "192.0.2.1";
    for (let i = 0; i < SIGN_IN_PER_IP_LIMIT; i++)
      signInLimiters.perIp.check(limitedIp);
    await caller().forgotPassword({ email });
    await afterResponse.mock.calls[0]![0]();
    const [message] = send.mock.calls[0]!;
    const link = new URL(
      message.text.split(/\s+/).find((word) => word.startsWith("https:"))!,
    );
    const token = link.searchParams.get("token")!;
    records.set("another-token-hash", live());
    tx.user.update.mockImplementation(
      ({ data }: { data: { passwordHash: string } }) => {
        account.passwordHash = data.passwordHash;
        return account;
      },
    );

    expect(await caller().resetPassword({ ...input, token })).toEqual({
      ok: true,
    });
    expect(findToken).toHaveBeenCalledWith({
      where: { tokenHash: sha256(token) },
      select: { userId: true, expiresAt: true },
    });
    expect(tx.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: { gt: expect.any(Date) as unknown },
      },
    });
    expect(tx.passwordResetToken.deleteMany).toHaveBeenLastCalledWith({
      where: { userId: user.id },
    });
    expect(records.size).toBe(0);
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: { passwordHash: account.passwordHash },
    });
    expect(getRounds(account.passwordHash)).toBe(BCRYPT_COST);
    expect(signInLimiters.perIp.check(limitedIp).allowed).toBe(false);
    expect(await signIn(input.password)).toMatchObject({ id: user.id });
    expect(await signIn(oldPassword)).toBeNull();
    await expect(
      caller().resetPassword({ ...input, token }),
    ).rejects.toMatchObject(invalidLink);
    expect(tx.user.update).toHaveBeenCalledTimes(1);
  });

  it.each(["unknown", "expired"])(
    "rejects an %s token with the generic error",
    async (state) => {
      findToken.mockResolvedValue(
        state === "unknown" ? null : { userId: user.id, expiresAt: new Date() },
      );
      await expect(caller().resetPassword(input)).rejects.toMatchObject(
        invalidLink,
      );
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.passwordResetToken.deleteMany).not.toHaveBeenCalled();
    },
  );

  it("rejects a token that was consumed or expired after lookup", async () => {
    findToken.mockResolvedValue(live());
    tx.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });
    await expect(caller().resetPassword(input)).rejects.toMatchObject(
      invalidLink,
    );
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("rejects a block after issuance without changing the password or sign-in limit", async () => {
    findToken.mockResolvedValue(live());
    tx.$queryRaw.mockResolvedValue([]);
    for (let i = 0; i < SIGN_IN_PER_EMAIL_LIMIT; i++)
      signInLimiters.perEmail.check(email);
    await expect(caller().resetPassword(input)).rejects.toMatchObject(
      invalidLink,
    );
    const [sql, value] = tx.$queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      string,
    ];
    expect(sql.join("?")).toContain(
      'WHERE id = ? AND "blockedAt" IS NULL FOR UPDATE',
    );
    expect(value).toBe(user.id);
    expect(tx.passwordResetToken.deleteMany).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(signInLimiters.perEmail.check(email).allowed).toBe(false);
  });

  it.each(["short", "é".repeat(37)])(
    "applies sign-up password rules before token lookup: %s",
    async (password) => {
      await expect(
        caller().resetPassword({ ...input, password }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(findToken).not.toHaveBeenCalled();
    },
  );
});
