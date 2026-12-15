import { notFound } from "next/navigation";

import { api } from "~/trpc/server";

/**
 * One saved search of the signed-in user, or the 404. The API has no "by id": the list holds at
 * most `MAX_SAVED_SEARCHES` (20) and only the user's own, so one page of 50 has them all.
 */
export async function getOwnSavedSearch(id: string) {
  const { items } = await api.savedSearch.list({ limit: 50 });
  return items.find((search) => search.id === id) ?? notFound();
}
