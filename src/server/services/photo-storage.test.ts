import {
  type DeleteObjectsCommand,
  type DeleteObjectsCommandOutput,
  type S3Client,
} from "@aws-sdk/client-s3";
import { expect, it, vi } from "vitest";

import { createS3PhotoStorage } from "./photo-storage";

it("reports partial failures even on HTTP 200 and retries the complete batch set", async () => {
  const keys = Array.from({ length: 1002 }, (_, i) => `properties/p/${i}.jpg`);
  const send = vi
    .fn<
      (
        command: DeleteObjectsCommand,
      ) => Promise<Pick<DeleteObjectsCommandOutput, "Errors">>
    >()
    .mockResolvedValue({})
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({
      Errors: [{ Key: keys.at(-1), Code: "AccessDenied" }],
    });
  const storage = createS3PhotoStorage({ send } as unknown as S3Client, "test");

  await expect(storage.remove(keys)).rejects.toThrow("Photo deletion failed");
  await storage.remove(keys);

  const batches = send.mock.calls.map(([cmd]) => cmd.input.Delete!.Objects!);
  expect(batches.map((batch) => batch.length)).toEqual([1000, 2, 1000, 2]);
  expect(batches.slice(2)).toEqual(batches.slice(0, 2));
  expect(batches[3]).toContainEqual({ Key: keys.at(-1) });
});
