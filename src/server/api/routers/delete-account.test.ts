import {
  DeleteObjectsCommand,
  type DeleteObjectsCommandOutput,
  type S3Client,
} from "@aws-sdk/client-s3";
import { type Session } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type DeleteAccountInput } from "~/lib/validators/user";
import { createCaller } from "~/server/api/root";
import { type AppPrismaClient } from "~/server/db-omit";
import * as photos from "~/server/services/photo-storage";

const userId = "owner";
const email = "Owner_1@example.com";
const session: Session = {
  user: { id: userId, role: "USER" },
  expires: new Date(Date.now() + 60_000).toISOString(),
};
const input = { confirm: true } as const;
const tx = {
  $queryRaw:
    vi.fn<(sql: TemplateStringsArray, value: string) => Promise<unknown[]>>(),
  $executeRaw:
    vi.fn<(sql: TemplateStringsArray, value: string) => Promise<number>>(),
  propertyImage: { findMany: vi.fn() },
  contactMessage: { updateMany: vi.fn() },
  report: { updateMany: vi.fn() },
  user: { delete: vi.fn() },
};
const commit = vi.fn();
const transaction = vi.fn(async (run: (client: typeof tx) => Promise<void>) => {
  await run(tx);
  commit();
});
const caller = (current: Session | null = session) =>
  createCaller({
    db: { $transaction: transaction } as unknown as AppPrismaClient,
    session: current,
    clientIp: null,
    headers: new Headers(),
  }).user;

// Exercise the real DeleteObjects adapter, replacing only the network boundary.
const send =
  vi.fn<
    (
      command: DeleteObjectsCommand,
    ) => Promise<Pick<DeleteObjectsCommandOutput, "Errors">>
  >();
const image = {
  propertyId: "draft",
  url: "properties/draft/a-display.jpg",
  thumbnailUrl: "properties/draft/a-thumb.webp",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(photos, "getPhotoStorage").mockReturnValue(
    photos.createS3PhotoStorage({ send } as unknown as S3Client, "test"),
  );
  tx.$queryRaw.mockResolvedValue([{ email }]);
  tx.propertyImage.findMany.mockResolvedValue([image]);
  send.mockResolvedValue({});
});
afterEach(() => vi.restoreAllMocks());

describe("user.deleteAccount", () => {
  it("requires a session", async () => {
    await expect(caller(null).deleteAccount(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { confirm: false },
    { confirm: "true" },
    { confirm: true, userId: "other" },
  ])("rejects %j without touching data", async (invalid) => {
    await expect(
      caller().deleteAccount(invalid as DeleteAccountInput),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(transaction).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects a stale session if a concurrent deletion won the user lock", async () => {
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(caller().deleteAccount(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("redacts linked history and deletes tokens and the session user in the same transaction", async () => {
    await expect(caller().deleteAccount(input)).resolves.toEqual({ ok: true });

    const [lock, id] = tx.$queryRaw.mock.calls[0]!;
    expect(lock.join("?")).toMatch(/FROM "User"\s+WHERE id = \?.*FOR UPDATE/);
    expect(id).toBe(userId);
    expect(tx.contactMessage.updateMany).toHaveBeenCalledWith({
      where: { userId },
      data: { name: "", email: "", subject: "", message: "" },
    });
    expect(tx.report.updateMany).toHaveBeenCalledWith({
      where: { reporterId: userId },
      data: { details: null },
    });
    expect(tx.report.updateMany).toHaveBeenCalledWith({
      where: { resolvedById: userId },
      data: { resolutionNote: null },
    });
    const [sql, identifier] = tx.$executeRaw.mock.calls[0]!;
    expect(sql.join("?")).toContain(
      'DELETE FROM "VerificationToken" WHERE identifier::citext = ?::citext',
    );
    expect(identifier).toBe(email);
    expect(tx.contactMessage.updateMany).toHaveBeenCalledBefore(tx.user.delete);
    expect(tx.report.updateMany).toHaveBeenCalledBefore(tx.user.delete);
    expect(tx.user.delete).toHaveBeenCalledWith({
      where: { id: userId },
      select: { id: true },
    });
    expect(send).toHaveBeenCalledBefore(commit);
  });

  it("locks all owned listings before reading keys and removes only files in their own galleries", async () => {
    tx.propertyImage.findMany.mockResolvedValue([
      image,
      {
        ...image,
        url: "https://example.test/x",
        thumbnailUrl: image.thumbnailUrl,
      },
      {
        propertyId: "deleted",
        url: "properties/deleted/x-display.png",
        thumbnailUrl: null,
      },
      {
        propertyId: "draft",
        url: "properties/draft2/y.jpg",
        thumbnailUrl: "properties/draft/../other/y.webp",
      },
      {
        propertyId: "draft",
        url: "//example.test/x",
        thumbnailUrl: "uploads/draft/x.jpg",
      },
    ]);

    await caller().deleteAccount(input);

    const [lock, ownerId] = tx.$queryRaw.mock.calls[1]!;
    expect(lock.join("?")).toContain(
      'FROM "Property" WHERE "ownerId" = ? ORDER BY id FOR UPDATE',
    );
    expect(ownerId).toBe(userId);
    expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
      tx.propertyImage.findMany.mock.invocationCallOrder[0]!,
    );
    expect(tx.propertyImage.findMany).toHaveBeenCalledWith({
      where: { property: { ownerId: userId } },
      select: { propertyId: true, url: true, thumbnailUrl: true },
    });
    expect(tx.propertyImage.findMany).toHaveBeenCalledBefore(tx.user.delete);
    expect(send).toHaveBeenCalledTimes(1);
    const [command] = send.mock.calls[0]!;
    expect(command).toBeInstanceOf(DeleteObjectsCommand);
    expect(command.input.Delete?.Objects).toEqual([
      { Key: image.url },
      { Key: image.thumbnailUrl },
      { Key: "properties/deleted/x-display.png" },
    ]);
  });

  it("needs neither storage for external URLs nor a token lookup without an email", async () => {
    vi.mocked(photos.getPhotoStorage).mockReturnValue(null);
    tx.$queryRaw.mockResolvedValueOnce([{ email: null }]);
    tx.propertyImage.findMany.mockResolvedValue([
      {
        propertyId: "seed",
        url: "https://example.test/x",
        thumbnailUrl: "HTTP://example.test/y",
      },
    ]);

    await expect(caller().deleteAccount(input)).resolves.toEqual({ ok: true });
    expect(photos.getPhotoStorage).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledOnce();
  });

  it("does not commit when storage is unconfigured or unreachable", async () => {
    vi.mocked(photos.getPhotoStorage).mockReturnValueOnce(null);
    send.mockRejectedValueOnce(new Error("network error"));
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(caller().deleteAccount(input)).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });
    }
    expect(commit).not.toHaveBeenCalled();
  });

  it("rolls back on per-key errors in a later batch and retries with the complete key set", async () => {
    const images = Array.from({ length: 501 }, (_, i) => ({
      propertyId: `p${i}`,
      url: `properties/p${i}/a-display.jpg`,
      thumbnailUrl: `properties/p${i}/a-thumb.webp`,
    }));
    tx.propertyImage.findMany.mockResolvedValue(images);
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({
      Errors: [{ Key: images[500]!.thumbnailUrl, Code: "AccessDenied" }],
    });

    await expect(caller().deleteAccount(input)).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      message: "Could not delete all photos. Please try again later.",
    });
    expect(commit).not.toHaveBeenCalled();
    await expect(caller().deleteAccount(input)).resolves.toEqual({ ok: true });
    expect(commit).toHaveBeenCalledOnce();
    const batches = send.mock.calls.map(([cmd]) => cmd.input.Delete!.Objects!);
    expect(batches.map((batch) => batch.length)).toEqual([1000, 2, 1000, 2]);
    expect(batches.slice(2)).toEqual(batches.slice(0, 2));
    expect(batches[3]).toContainEqual({ Key: images[500]!.thumbnailUrl });
  });

  it("leaves files intact if the database cannot apply the cascade", async () => {
    tx.user.delete.mockRejectedValueOnce(new Error("database down"));
    await expect(caller().deleteAccount(input)).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
    expect(send).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });
});
