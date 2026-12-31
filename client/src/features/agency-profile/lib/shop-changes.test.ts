import { describe, expect, it } from "vitest";
import type { Branch } from "@/features/organization";
import { buildShopChanges, EMPTY_SHOP_DRAFTS, findShopProblem, newShopForm, patternForHours, toShopForm } from "./shop-changes";

const branch: Branch = {
  id: "b1",
  organizationId: "o1",
  name: "Houghton",
  code: null,
  address: "1 High St",
  phone: null,
  email: null,
  openingPattern: "mon-fri",
  bankHolidaysOpen: false,
  openingHours: newShopForm().openingHours,
  isDefault: true,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("newShopForm", () => {
  it("starts Monday to Friday, 8 to 5", () => {
    const hours = newShopForm().openingHours;
    expect(hours.map((h) => h.open)).toEqual([true, true, true, true, true, false, false]);
    expect(hours[0]).toEqual({ day: "Mon", open: true, openTime: "08:00", closeTime: "17:00" });
  });
});

describe("buildShopChanges", () => {
  it("sends nothing for an edit put back as it was", () => {
    const drafts = { edits: { b1: toShopForm(branch) }, added: [] };
    expect(buildShopChanges([branch], drafts)).toEqual([]);
    expect(buildShopChanges([branch], EMPTY_SHOP_DRAFTS)).toEqual([]);
  });

  it("updates only the fields that changed, clearing blanks to null", () => {
    const form = { ...toShopForm(branch), address: " ", phone: "01915 000000" };
    const [change] = buildShopChanges([branch], { edits: { b1: form }, added: [] });
    expect(change).toMatchObject({ kind: "update", key: "b1" });
    expect(change.input).toEqual({ address: null, phone: "01915 000000" });
  });

  it("sends the whole week when any day changed", () => {
    const form = toShopForm(branch);
    form.openingHours = form.openingHours.map((h) => (h.day === "Sat" ? { ...h, open: true } : h));
    const [change] = buildShopChanges([branch], { edits: { b1: form }, added: [] });
    expect(Object.keys(change.input)).toEqual(["openingHours", "openingPattern"]);
    expect(change.input.openingPattern).toBe("mon-sat");
    expect(change.input.openingHours).toHaveLength(7);
  });

  it("creates each new shop after the updates", () => {
    const changes = buildShopChanges([branch], {
      edits: { b1: { ...toShopForm(branch), name: "Houghton shop" } },
      added: [{ key: "new-1", form: { ...newShopForm(), name: " Durham " } }],
    });
    expect(changes.map((c) => c.kind)).toEqual(["update", "create"]);
    expect(changes[1].input).toMatchObject({ name: "Durham", phone: null, address: null, openingPattern: "mon-fri" });
  });
});

describe("patternForHours", () => {
  const week = (days: string) => newShopForm().openingHours.map((h, i) => ({ ...h, open: days[i] === "1" }));

  it("names the three exact weeks", () => {
    expect(patternForHours(week("1111100"), "seven-days")).toBe("mon-fri");
    expect(patternForHours(week("1111110"), "mon-fri")).toBe("mon-sat");
    expect(patternForHours(week("1111111"), "mon-fri")).toBe("seven-days");
  });

  it("keeps the existing pattern for any other week, else takes the closest", () => {
    expect(patternForHours(week("0111100"), "mon-sat")).toBe("mon-sat");
    expect(patternForHours(week("0111100"))).toBe("mon-fri");
    expect(patternForHours(week("0111110"))).toBe("mon-sat");
    expect(patternForHours(week("0000001"))).toBe("seven-days");
  });
});

describe("findShopProblem", () => {
  it("asks for a name and complete times", () => {
    const unnamed = buildShopChanges([], { edits: {}, added: [{ key: "new-1", form: newShopForm() }] });
    expect(findShopProblem(unnamed)).toBe("Give every shop a name before saving.");

    const form = { ...newShopForm(), name: "Durham" };
    form.openingHours = form.openingHours.map((h, i) => (i === 0 ? { ...h, openTime: "" } : h));
    const noTime = buildShopChanges([], { edits: {}, added: [{ key: "new-1", form }] });
    expect(findShopProblem(noTime)).toBe("Check the opening times for Durham.");
  });
});
