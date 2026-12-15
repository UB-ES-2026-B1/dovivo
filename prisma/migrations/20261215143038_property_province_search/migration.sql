-- Add the key before enforcing NOT NULL so existing listings can be backfilled.
ALTER TABLE "Property" ADD COLUMN "provinceSearch" TEXT;

-- Match normalizeSearchText for Spanish province names, as in the US-10 backfill.
-- Use Unicode escapes for the combining marks and whitespace so the ranges are visible.
CREATE FUNCTION property_province_key(value TEXT) RETURNS TEXT LANGUAGE SQL IMMUTABLE STRICT AS $$
  SELECT btrim(
    regexp_replace(
      regexp_replace(
        translate(
          lower(
            regexp_replace(
              normalize(translate(value, 'ŀĿ', 'll'), NFD),
              U&'[\0300-\036F\1AB0-\1AFF\1DC0-\1DFF\20D0-\20FF\FE20-\FE2F]', '', 'g')),
          '’‘`´', repeat('''', 4)),
        '[·.]', '', 'g'),
      U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+', ' ', 'g'),
    ' ')
$$;

-- CI migrates before replacing the container. The old app can still insert a listing
-- or edit its province without supplying a new key. Keep those rows searchable too.
-- Remove this fallback and both functions once pre-US-15 writers can no longer run.
CREATE FUNCTION fill_legacy_province_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."provinceSearch" IS NULL OR
     (TG_OP = 'UPDATE' AND NEW.province IS DISTINCT FROM OLD.province
      AND NEW."provinceSearch" = OLD."provinceSearch") THEN
    NEW."provinceSearch" := property_province_key(NEW.province);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Property_legacy_province_key"
BEFORE INSERT OR UPDATE OF province ON "Property"
FOR EACH ROW EXECUTE FUNCTION fill_legacy_province_key();

UPDATE "Property" SET "provinceSearch" = property_province_key(province)
WHERE "provinceSearch" IS NULL;
ALTER TABLE "Property" ALTER COLUMN "provinceSearch" SET NOT NULL;

-- Keep the original province index for the dropdown's display-name pagination.
CREATE INDEX "Property_provinceSearch_idx" ON "Property"("provinceSearch");
