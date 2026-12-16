import { Prisma } from "@prisma/client";

import { type SendContactInput } from "~/lib/validators/contact";
import { type AppPrismaClient } from "~/server/db-omit";

export async function saveContactMessage(
  db: Pick<AppPrismaClient, "contactMessage">,
  input: SendContactInput,
  userId: string | null,
) {
  const create = (ownerId: string | null) =>
    db.contactMessage.create({
      data: { ...input, userId: ownerId, status: "OPEN" },
      select: { id: true },
    });

  try {
    return await create(userId);
  } catch (error) {
    // The only foreign key is userId. The account may have disappeared after JWT issuance.
    if (
      userId !== null &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    ) {
      return create(null);
    }
    throw error;
  }
}
