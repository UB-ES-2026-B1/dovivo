-- Follow-up to 20261109100000_property_search_columns (#106), now that every running app writes
-- `citySearch` and `neighborhoodSearch` itself. Backwards compatible with that app: it always
-- writes both columns and never filters on `city` or `neighborhood`.

-- Same rules as `normalizeSearchText` (src/lib/search-text.ts), step by step: `ŀ` → `l`, NFD,
-- combining marks removed, lower case, typographic apostrophes as ', no middle dot or full stops,
-- any run of whitespace (JS `\s`, including U+00A0) as one space, trimmed. Only used to backfill
-- here; the app keeps writing the JS value, so the stored keys and the query keys always come from
-- the same function.
CREATE FUNCTION pg_temp.search_key(value TEXT) RETURNS TEXT LANGUAGE SQL IMMUTABLE AS $$
  SELECT btrim(
    regexp_replace(
      regexp_replace(
        translate(
          lower(
            regexp_replace(
              normalize(translate(value, 'ŀĿ', 'll'), NFD),
              '[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]', '', 'g')),
          '’‘`´', repeat('''', 4)),
        '[·.]', '', 'g'),
      '[\t\n\v\f\r    -     　﻿]+', ' ', 'g'),
    ' ')
$$;

-- Rows the app before US-10 created while US-10 was being deployed: they got the `DEFAULT ''`
-- and no neighbourhood key, so the location filters never found them. Rows the app wrote are
-- left as they are.
UPDATE "Property" SET "citySearch" = pg_temp.search_key("city") WHERE "citySearch" = '';
UPDATE "Property" SET "neighborhoodSearch" = NULLIF(pg_temp.search_key("neighborhood"), '')
WHERE "neighborhoodSearch" IS NULL AND "neighborhood" IS NOT NULL;

DROP FUNCTION pg_temp.search_key(TEXT);

-- No default any more: a create that forgets `citySearch` now fails instead of hiding the listing
-- from the city filter.
-- AlterTable
ALTER TABLE "Property" ALTER COLUMN "citySearch" DROP DEFAULT;

-- Only the app before US-10 filtered on these columns.
-- DropIndex
DROP INDEX "Property_city_idx";

-- DropIndex
DROP INDEX "Property_neighborhood_idx";
