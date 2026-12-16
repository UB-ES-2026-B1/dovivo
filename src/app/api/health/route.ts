import { env } from "~/env";
import { db } from "~/server/db";

export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe used by Docker healthchecks and uptime monitors. `version` is the
 * commit SHA of the running image, so the deploy can tell the new container from the old one.
 */
export async function GET() {
  const version = env.APP_VERSION ?? "dev";
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", db: "up", version });
  } catch {
    return Response.json(
      { status: "error", db: "down", version },
      { status: 503 },
    );
  }
}
