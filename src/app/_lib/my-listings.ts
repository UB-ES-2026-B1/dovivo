import {
  nextListingStatuses,
  settableListingStatusSchema,
  type SettableListingStatus,
} from "~/lib/validators/property";

// Plain shapes instead of importing the tRPC types, so this file stays importable from unit tests
// without loading the React client (as `listing-text.ts`).
type ListingStatus = "DRAFT" | "PUBLISHED" | "RESERVED" | "CLOSED";
type ListingType = "SALE" | "RENT";
/** The statuses an owner can choose on "My listings" (US-20): `property.setStatus` input. */
export type SettableStatus = SettableListingStatus;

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

/**
 * What "My listings" says after coming back from an edit or a delete (`?done=`), or under the
 * status buttons after a status change (US-20).
 */
export function myListingsNotice(done: unknown): string | null {
  switch (done) {
    case "updated":
      return "Your changes have been saved.";
    case "deleted":
      return "The listing has been deleted. It no longer appears in the search.";
    case "reserved":
      return "The listing is marked as reserved. It no longer appears in the search, but its page still opens and people can still message you.";
    case "sold":
      return "The listing is marked as sold. It no longer appears in the search and no one can send you new messages about it.";
    case "rented":
      return "The listing is marked as rented. It no longer appears in the search and no one can send you new messages about it.";
    case "reopened":
      return "The listing is available again and back in the search.";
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

/** A button that changes the status of a listing on "My listings" (US-20.F1). */
export type StatusAction = { status: SettableStatus; label: string };

/** Order of the status buttons: the most likely next step first, going back last. */
const STATUS_ACTION_ORDER: readonly SettableStatus[] = [
  "RESERVED",
  "CLOSED",
  "PUBLISHED",
];

/**
 * The status buttons of a listing, in the order shown. Which ones come from
 * `nextListingStatuses`, the same table `property.setStatus` checks (docs/api.md, US-20), so no
 * button leads to a `CONFLICT`:
 * - published: reserve it, or close it (sold or rented);
 * - reserved: close it, or cancel the reservation (back to published);
 * - sold or rented: only publish it again (to reserve it, reopen it first).
 * Drafts have none: they are published from their photos step ("Finish and publish").
 */
export function statusActions(
  status: ListingStatus,
  listingType: ListingType,
): StatusAction[] {
  const next = nextListingStatuses(status);
  return STATUS_ACTION_ORDER.filter((target) => next.includes(target)).map(
    (target) => ({
      status: target,
      label: statusActionLabel(target, status, listingType),
    }),
  );
}

function statusActionLabel(
  target: SettableStatus,
  current: ListingStatus,
  listingType: ListingType,
): string {
  switch (target) {
    case "RESERVED":
      return "Mark as reserved";
    case "CLOSED":
      return listingType === "RENT" ? "Mark as rented" : "Mark as sold";
    case "PUBLISHED":
      return current === "RESERVED" ? "Cancel reservation" : "Publish again";
  }
}

/** The `?done=` value after a status change, so the notice says what happened. */
export function statusChangeDone(
  status: SettableStatus,
  listingType: ListingType,
): "reserved" | "sold" | "rented" | "reopened" {
  switch (status) {
    case "RESERVED":
      return "reserved";
    case "CLOSED":
      return listingType === "RENT" ? "rented" : "sold";
    case "PUBLISHED":
      return "reopened";
  }
}

/** The status posted by the clicked button. `null` if it isn't one the owner can choose. */
export function readListingStatus(form: FormData): SettableStatus | null {
  const parsed = settableListingStatusSchema.safeParse(form.get("status"));
  return parsed.success ? parsed.data : null;
}

/**
 * Sale or rent, posted with the status form only to word the notice ("sold" or "rented").
 * Anything else counts as a sale: a forged value can only change that word.
 */
export function readListingType(form: FormData): ListingType {
  return form.get("listingType") === "RENT" ? "RENT" : "SALE";
}
