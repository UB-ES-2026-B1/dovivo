import { type Prisma, type SavedSearch } from "@prisma/client";

import { savedSearchFiltersSchema } from "~/lib/validators/property";
import { type AppPrismaClient } from "~/server/db-omit";
import { type EmailMessage, type EmailSender } from "./email";
import { escapeHtml, listingUrl, oneLine } from "./new-message-email";
import { propertyListWhere } from "./property-list";

const SEARCH_BATCH = 25;
const LISTING_BATCH = 100;

type AlertSearch = Pick<
  SavedSearch,
  "name" | "filters" | "createdAt" | "lastAlertedAt" | "lastAlertedPropertyId"
> & { email: string };

function publicationWindow(
  { createdAt, lastAlertedAt, lastAlertedPropertyId }: AlertSearch,
  through: Date,
): Prisma.PropertyWhereInput {
  if (!lastAlertedAt || lastAlertedAt <= createdAt) {
    return { publishedAt: { gt: createdAt, lte: through } };
  }
  // The old timestamp-only checkpoint covered the entire millisecond.
  if (lastAlertedPropertyId === null) {
    return { publishedAt: { gt: lastAlertedAt, lte: through } };
  }
  return {
    publishedAt: { gte: lastAlertedAt, lte: through },
    OR: [
      { publishedAt: { gt: lastAlertedAt } },
      { publishedAt: lastAlertedAt, id: { gt: lastAlertedPropertyId } },
    ],
  };
}

function alertEmail(
  { email, name }: AlertSearch,
  listings: { id: string; title: string }[],
  appUrl: string,
): EmailMessage {
  const intro = `New listings matching "${oneLine(name)}"`;
  const manageUrl = `${appUrl}/saved-searches`;
  const links = listings.map(({ id, title }) => ({
    title: oneLine(title),
    url: listingUrl(appUrl, id),
  }));
  return {
    to: email,
    subject: intro,
    text: [
      intro,
      "",
      ...links.map(({ title, url }) => `${title}: ${url}`),
      "",
      `Manage your alerts: ${manageUrl}`,
    ].join("\n"),
    html: `<p>${escapeHtml(intro)}</p><ul>${links
      .map(
        ({ title, url }) =>
          `<li><a href="${escapeHtml(url)}">${escapeHtml(title)}</a></li>`,
      )
      .join(
        "",
      )}</ul><p><a href="${escapeHtml(manageUrl)}">Manage your alerts</a></p>`,
  };
}

async function alertOne(
  db: AppPrismaClient,
  sender: EmailSender,
  appUrl: string,
  id: string,
  through: Date,
) {
  await db.$transaction(
    async (tx) => {
      // Recheck eligibility and read the checkpoint under the same lock. Other instances
      // skip this search while its email is in flight; edits/deletes serialize with delivery.
      const [search] = await tx.$queryRaw<AlertSearch[]>`
        SELECT s.name, s.filters, s."createdAt", s."lastAlertedAt",
               s."lastAlertedPropertyId", u.email::text AS email
        FROM "SavedSearch" s JOIN "User" u ON u.id = s."userId"
        WHERE s.id = ${id} AND s."alertsEnabled"
          AND u."blockedAt" IS NULL AND u.email IS NOT NULL
        FOR UPDATE OF s SKIP LOCKED`;
      if (!search) return;

      const filters = savedSearchFiltersSchema.parse(search.filters);
      const listings = await tx.property.findMany({
        where: {
          AND: [
            propertyListWhere(filters),
            { owner: { blockedAt: null } },
            publicationWindow(search, through),
          ],
        },
        select: { id: true, title: true, publishedAt: true },
        orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
        take: LISTING_BATCH,
      });
      const last = listings.at(-1);
      if (!last?.publishedAt) return;

      await sender.send(alertEmail(search, listings, appUrl));
      await tx.savedSearch.update({
        where: { id },
        data: {
          lastAlertedAt: last.publishedAt,
          lastAlertedPropertyId: last.id,
        },
        select: { id: true },
      });
    },
    // Allow for the SMTP connection, greeting and socket timeouts (email.ts).
    { timeout: 45_000 },
  );
}

/** One bounded page per tick. Rotate past failures and empty searches as well as successes. */
export async function runSavedSearchAlerts(
  db: AppPrismaClient,
  sender: EmailSender,
  appUrl: string,
  afterId?: string,
) {
  // Give in-flight publications time to commit before moving a checkpoint past them.
  const through = new Date(Date.now() - 60_000);
  const searches = await db.savedSearch.findMany({
    where: {
      alertsEnabled: true,
      user: { blockedAt: null, email: { not: null } },
      ...(afterId && { id: { gt: afterId } }),
    },
    select: { id: true },
    orderBy: { id: "asc" },
    take: SEARCH_BATCH,
  });
  for (const { id } of searches) {
    try {
      await alertOne(db, sender, appUrl, id, through);
    } catch {
      // SMTP errors may contain addresses. Keep the checkpoint and retry on the next pass.
      console.warn(`[savedSearch] Alert failed for ${id}; will retry`);
    }
  }
  return searches.length === SEARCH_BATCH ? searches.at(-1)?.id : undefined;
}
