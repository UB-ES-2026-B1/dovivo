/**
 * Search keys for location filters (US-10). Postgres `mode: "insensitive"` and citext ignore case
 * but not accents, so we store normalised copies of `city`, `province` and `neighborhood` and filter
 * with a plain, indexed equals. The same function normalises what the user types.
 *
 * The app uses this for stored keys and queries alike. SQL in the location migrations covers
 * backfills and older app versions during rollout (except for the Greek final sigma). If the
 * rules change, recompute stored keys with a script that calls this function.
 */

/**
 * Lower case, no accents (`Martí` → `marti`), no Catalan middle dot or full stops (`Paral·lel`,
 * `Paral.lel` → `parallel`), typographic apostrophes as `'` and single spaces.
 */
export function normalizeSearchText(text: string): string {
  return (
    text
      // `ŀ` (U+0140) has no canonical decomposition, so NFD alone would keep it.
      .replace(/[ŀĿ]/g, "l")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[’‘`´]/g, "'")
      .replace(/[·.]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Store all three keys whenever a listing's location is written. */
export function propertySearchColumns({
  city,
  province,
  neighborhood,
}: {
  city: string;
  province: string;
  neighborhood?: string | null;
}) {
  const neighborhoodSearch = neighborhood
    ? normalizeSearchText(neighborhood)
    : "";
  return {
    citySearch: normalizeSearchText(city),
    provinceSearch: normalizeSearchText(province),
    neighborhoodSearch: neighborhoodSearch || null,
  };
}
