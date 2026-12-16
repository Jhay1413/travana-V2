import { describe, expect, it } from "vitest";
import { buildDealFinderListQuery } from "../api/deal-finder.api";
import { dealFinderCardActions, editedToast, HIDDEN_BY_TRAVANA_LABEL, removeConfirmCopy, removedToast } from "./deal-finder-card";
import { DEAL_FINDER_OWNER_OPTIONS, parseOwner } from "./deal-finder-filters";
import { formatLastActive, validateDealFinderPassword, validateNewDealFinder } from "./deal-finder-form";

describe("dealFinderCardActions", () => {
  it("lets the owner edit and remove, and never offers Add to social posts", () => {
    expect(dealFinderCardActions({ mine: true, status: "active" })).toEqual({ canEdit: true, canRemove: true, hiddenByTravana: false, canAddToSocial: false });
  });
  it("makes other people's deals read-only", () => {
    expect(dealFinderCardActions({ mine: false, status: "active" })).toMatchObject({ canEdit: false, canRemove: false, canAddToSocial: false });
  });
  it("badges the owner's own hidden deal but keeps it editable", () => {
    expect(dealFinderCardActions({ mine: true, status: "hidden" })).toMatchObject({ hiddenByTravana: true, canEdit: true, canRemove: true });
    expect(HIDDEN_BY_TRAVANA_LABEL).toBe("Hidden by Travana");
  });
});

describe("removeConfirmCopy", () => {
  it("says agencies that already added it will see it as withdrawn", () => {
    const copy = removeConfirmCopy("Majorca deal");
    expect(copy.body).toContain("Majorca deal");
    expect(copy.body).toMatch(/Agencies that already added it/);
    expect(copy.body).toMatch(/withdrawn/);
  });
  it("copes with no title", () => {
    expect(removeConfirmCopy(null).body).toContain("this deal");
  });
});

describe("editedToast", () => {
  it("tells agencies only when the content changed", () => {
    expect(editedToast(true).description).toMatch(/changed/);
    expect(editedToast(false).description).toMatch(/not notified/);
  });
});

describe("board filters", () => {
  it("offers All and Mine, defaulting to all", () => {
    expect(DEAL_FINDER_OWNER_OPTIONS.map((o) => o.value)).toEqual(["all", "mine"]);
    expect(parseOwner("mine")).toBe("mine");
    expect(parseOwner("other")).toBe("all");
  });
  it("leaves the default owner and empty search out of the request", () => {
    expect(buildDealFinderListQuery({ page: 1, pageSize: 24, search: " ", owner: "all" })).toEqual({ page: 1, pageSize: 24 });
    expect(buildDealFinderListQuery({ page: 2, pageSize: 24, search: " bali ", owner: "mine" })).toEqual({ page: 2, pageSize: 24, search: "bali", owner: "mine" });
  });
});

describe("Super Admin form", () => {
  const ok = { firstName: "Grok", lastName: "Bot", email: "grok@example.com", password: "0123456789" };
  it("accepts a complete draft", () => {
    expect(validateNewDealFinder(ok)).toBeNull();
  });
  it("needs names, an email and a password of at least 10 characters", () => {
    expect(validateNewDealFinder({ ...ok, firstName: " " })).toMatch(/first name/);
    expect(validateNewDealFinder({ ...ok, lastName: "" })).toMatch(/last name/);
    expect(validateNewDealFinder({ ...ok, email: "nope" })).toMatch(/email/);
    expect(validateNewDealFinder({ ...ok, password: "123456789" })).toMatch(/at least 10/);
    expect(validateDealFinderPassword("0123456789")).toBeNull();
  });
  it("writes last active, or Never", () => {
    expect(formatLastActive(null)).toBe("Never");
    expect(formatLastActive("2026-12-16T10:00:00Z")).toBe("16 Dec 2026");
  });
});

describe("removedToast", () => {
  it("tells agencies about a withdrawal only when the deal was visible", () => {
    expect(removedToast("withdrawn").description).toMatch(/withdrawn/);
    expect(removedToast("hidden").description).toMatch(/hidden by Travana/);
    expect(removedToast("hidden").description).not.toMatch(/withdrawn/);
  });
});
