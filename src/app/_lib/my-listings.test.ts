import { describe, expect, it } from "vitest";

import {
  deleteListingHref,
  editListingHref,
  formatListingDate,
  myListingDates,
  myListingsNotice,
  myListingStatusLabel,
  myListingStatusTone,
  readListingId,
  saveChangesLabel,
} from "./my-listings";

describe("myListingStatusLabel", () => {
  it("names every status", () => {
    expect(myListingStatusLabel("DRAFT", "SALE")).toBe("Draft");
    expect(myListingStatusLabel("PUBLISHED", "SALE")).toBe("Published");
    expect(myListingStatusLabel("RESERVED", "RENT")).toBe("Reserved");
  });

  it("says sold or rented depending on the operation", () => {
    expect(myListingStatusLabel("CLOSED", "SALE")).toBe("Sold");
    expect(myListingStatusLabel("CLOSED", "RENT")).toBe("Rented");
  });
});

describe("myListingStatusTone", () => {
  it("marks drafts, live listings and the ones no longer on offer", () => {
    expect(myListingStatusTone("DRAFT")).toBe("draft");
    expect(myListingStatusTone("PUBLISHED")).toBe("live");
    expect(myListingStatusTone("RESERVED")).toBe("inactive");
    expect(myListingStatusTone("CLOSED")).toBe("inactive");
  });
});

describe("formatListingDate", () => {
  it("uses the Spanish day, not the server's", () => {
    // 23:30 UTC on 30 Nov is already 1 Dec in Barcelona.
    expect(formatListingDate(new Date("2026-11-30T23:30:00Z"))).toBe(
      "1 Dec 2026",
    );
  });
});

describe("myListingDates", () => {
  const updatedAt = new Date("2026-12-01T10:00:00Z");

  it("shows when it was published and last edited", () => {
    expect(
      myListingDates({
        publishedAt: new Date("2026-11-20T10:00:00Z"),
        updatedAt,
      }),
    ).toBe("Published 20 Nov 2026 · Last edited 1 Dec 2026");
  });

  it("says a draft was never published", () => {
    expect(myListingDates({ publishedAt: null, updatedAt })).toBe(
      "Not published yet · Last edited 1 Dec 2026",
    );
  });
});

describe("listing links", () => {
  it("builds the edit and delete pages, escaping the id", () => {
    expect(editListingHref("prop_1")).toBe("/my-listings/prop_1/edit");
    expect(deleteListingHref("a/b")).toBe("/my-listings/a%2Fb/delete");
  });
});

describe("myListingsNotice", () => {
  it("confirms an edit or a delete", () => {
    expect(myListingsNotice("updated")).toBe("Your changes have been saved.");
    expect(myListingsNotice("deleted")).toMatch(/deleted/);
  });

  it("says nothing for anything else", () => {
    expect(myListingsNotice(undefined)).toBeNull();
    expect(myListingsNotice("hacked")).toBeNull();
    expect(myListingsNotice(["updated"])).toBeNull();
  });
});

describe("readListingId", () => {
  function form(value?: string) {
    const data = new FormData();
    if (value !== undefined) data.set("propertyId", value);
    return data;
  }

  it("reads the trimmed id", () => {
    expect(readListingId(form(" prop_1 "))).toBe("prop_1");
  });

  it("refuses a missing, empty or too long id", () => {
    expect(readListingId(form())).toBeNull();
    expect(readListingId(form("  "))).toBeNull();
    expect(readListingId(form("x".repeat(51)))).toBeNull();
  });
});

describe("saveChangesLabel", () => {
  it("says to wait while the photos are busy, so saving doesn't cut an upload", () => {
    expect(saveChangesLabel({ saving: false, photosBusy: true })).toBe(
      "Wait for the photos to finish",
    );
  });

  it("says it is saving, even if photos started meanwhile", () => {
    expect(saveChangesLabel({ saving: true, photosBusy: false })).toBe(
      "Saving…",
    );
    expect(saveChangesLabel({ saving: true, photosBusy: true })).toBe(
      "Saving…",
    );
  });

  it("is the normal label otherwise", () => {
    expect(saveChangesLabel({ saving: false, photosBusy: false })).toBe(
      "Save changes",
    );
  });
});
