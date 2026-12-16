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
  readListingStatus,
  readListingType,
  saveChangesLabel,
  statusActions,
  statusChangeDone,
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

  it("confirms every status change, saying what it means for the listing", () => {
    expect(myListingsNotice("reserved")).toMatch(/reserved.*still message/);
    expect(myListingsNotice("sold")).toMatch(/sold.*no one can send/);
    expect(myListingsNotice("rented")).toMatch(/rented.*no one can send/);
    expect(myListingsNotice("reopened")).toMatch(/back in the search/);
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

describe("statusActions", () => {
  const targets = (...args: Parameters<typeof statusActions>) =>
    statusActions(...args).map((action) => action.status);

  it("offers reserving or closing a published listing", () => {
    expect(statusActions("PUBLISHED", "SALE")).toEqual([
      { status: "RESERVED", label: "Mark as reserved" },
      { status: "CLOSED", label: "Mark as sold" },
    ]);
  });

  it("says rented instead of sold for a rental", () => {
    expect(statusActions("PUBLISHED", "RENT")[1]?.label).toBe("Mark as rented");
    expect(statusActions("RESERVED", "RENT")[0]?.label).toBe("Mark as rented");
  });

  it("lets a reserved listing close or go back to published", () => {
    expect(statusActions("RESERVED", "SALE")).toEqual([
      { status: "CLOSED", label: "Mark as sold" },
      { status: "PUBLISHED", label: "Cancel reservation" },
    ]);
  });

  it("only offers publishing again once sold or rented, as the API refuses reserving it", () => {
    expect(statusActions("CLOSED", "SALE")).toEqual([
      { status: "PUBLISHED", label: "Publish again" },
    ]);
    expect(targets("CLOSED", "RENT")).toEqual(["PUBLISHED"]);
  });

  it("has nothing for a draft, which is published from its photos step", () => {
    expect(statusActions("DRAFT", "SALE")).toEqual([]);
  });

  it("never offers the current status or a draft", () => {
    for (const status of ["PUBLISHED", "RESERVED", "CLOSED"] as const) {
      for (const type of ["SALE", "RENT"] as const) {
        const offered = targets(status, type);
        expect(offered).not.toContain(status);
        expect(offered).not.toContain("DRAFT");
      }
    }
  });
});

describe("statusChangeDone", () => {
  it("names what happened for the notice", () => {
    expect(statusChangeDone("RESERVED", "SALE")).toBe("reserved");
    expect(statusChangeDone("CLOSED", "SALE")).toBe("sold");
    expect(statusChangeDone("CLOSED", "RENT")).toBe("rented");
    expect(statusChangeDone("PUBLISHED", "RENT")).toBe("reopened");
  });
});

describe("readListingStatus", () => {
  function form(value?: string) {
    const data = new FormData();
    if (value !== undefined) data.set("status", value);
    return data;
  }

  it("reads a status the owner can choose", () => {
    expect(readListingStatus(form("RESERVED"))).toBe("RESERVED");
    expect(readListingStatus(form("CLOSED"))).toBe("CLOSED");
    expect(readListingStatus(form("PUBLISHED"))).toBe("PUBLISHED");
  });

  it("refuses a missing status, a draft or anything else", () => {
    expect(readListingStatus(form())).toBeNull();
    expect(readListingStatus(form("DRAFT"))).toBeNull();
    expect(readListingStatus(form("SOLD"))).toBeNull();
    expect(readListingStatus(form("reserved"))).toBeNull();
  });
});

describe("readListingType", () => {
  it("reads a rental, and counts anything else as a sale", () => {
    const data = new FormData();
    data.set("listingType", "RENT");
    expect(readListingType(data)).toBe("RENT");
    data.set("listingType", "SALE");
    expect(readListingType(data)).toBe("SALE");
    data.set("listingType", "hacked");
    expect(readListingType(data)).toBe("SALE");
    expect(readListingType(new FormData())).toBe("SALE");
  });
});
