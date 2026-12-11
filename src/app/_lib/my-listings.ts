// Plain shapes instead of importing the tRPC types, so this file stays importable from unit tests
// without loading the React client (as `listing-text.ts`).
type ListingStatus = "DRAFT" | "PUBLISHED" | "RESERVED" | "CLOSED";
type ListingType = "SALE" | "RENT";

/** "My listings" page (US-19.F1). */
export const MY_LISTINGS_PATH = "/my-listings";

/** Status badge on "My listings" (US-19: "I see the list of my listings with their status"). */
export function myListingStatusLabel(
  status: ListingStatus,
  listingType: ListingType,
): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "PUBLISHED":
      return "Published";
    case "RESERVED":
      return "Reserved";
    case "CLOSED":
      return listingType === "RENT" ? "Rented" : "Sold";
  }
}

/** Badge colours: drafts stand out, as they aren't visible to anyone else yet. */
export function myListingStatusTone(
  status: ListingStatus,
): "draft" | "live" | "inactive" {
  switch (status) {
    case "DRAFT":
      return "draft";
    case "PUBLISHED":
      return "live";
    case "RESERVED":
    case "CLOSED":
      return "inactive";
  }
}

/** "1 Dec 2026": the dates on "My listings". Fixed time zone so server and browser agree. */
export function formatListingDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Madrid",
  }).format(date);
}

/** The line under each listing: when it was published, or that it never was. */
export function myListingDates({
  publishedAt,
  updatedAt,
}: {
  publishedAt: Date | null;
  updatedAt: Date;
}): string {
  const updated = `Last edited ${formatListingDate(updatedAt)}`;
  return publishedAt
    ? `Published ${formatListingDate(publishedAt)} · ${updated}`
    : `Not published yet · ${updated}`;
}

/**
 * The submit button of the edit form (US-19.F2). It waits while photos are uploading: saving
 * leaves the page, which would cut the upload and lose the photo.
 */
export function saveChangesLabel({
  saving,
  photosBusy,
}: {
  saving: boolean;
  photosBusy: boolean;
}): string {
  if (saving) return "Saving…";
  if (photosBusy) return "Wait for the photos to finish";
  return "Save changes";
}

/** Edit page of a listing (US-19.F2). */
export function editListingHref(id: string): string {
  return `${MY_LISTINGS_PATH}/${encodeURIComponent(id)}/edit`;
}

/** Delete confirmation page of a listing (US-19.F2), used when the dialog can't open (no JS). */
export function deleteListingHref(id: string): string {
  return `${MY_LISTINGS_PATH}/${encodeURIComponent(id)}/delete`;
}

/** What "My listings" says after coming back from an edit or a delete (`?done=`). */
export function myListingsNotice(done: unknown): string | null {
  switch (done) {
    case "updated":
      return "Your changes have been saved.";
    case "deleted":
      return "The listing has been deleted. It no longer appears in the search.";
    default:
      return null;
  }
}

/**
 * The listing id posted by the edit and delete forms. `null` when it is missing or can't be an
 * id (the length matches `propertyIdSchema`, max 50): then nothing is sent to the API.
 */
export function readListingId(form: FormData): string | null {
  const value = form.get("propertyId");
  const id = typeof value === "string" ? value.trim() : "";
  return id === "" || id.length > 50 ? null : id;
}
