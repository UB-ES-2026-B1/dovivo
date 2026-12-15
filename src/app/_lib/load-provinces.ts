import { api } from "~/trpc/server";

/** Safety limit: 10 pages of 50 names, far more than the provinces there are. */
const MAX_PROVINCE_PAGES = 10;

/** Every province with published listings, for the dropdown. The API returns them in pages. */
export async function loadProvinces(): Promise<string[]> {
  const provinces: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PROVINCE_PAGES; page++) {
    const { items, nextCursor } = await api.preference.provinces({ cursor });
    provinces.push(...items);
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  return provinces;
}
