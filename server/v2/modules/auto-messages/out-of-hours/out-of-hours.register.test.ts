import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./out-of-hours.repository", () => ({ outOfHoursRepository: { listShopBranches: vi.fn() } }));

import { getAutoMessageDefinition, resetRegisteredAutoMessages } from "../auto-messages.registry";
import { checkOutOfHoursReady } from "./out-of-hours.register";
import { outOfHoursRepository } from "./out-of-hours.repository";

const list = vi.mocked(outOfHoursRepository.listShopBranches);
const hours = [{ day: "Mon", open: true, openTime: "09:00", closeTime: "17:00" }];
const branch = (over: Record<string, unknown> = {}) => ({ id: "b", isDefault: true, branchType: "shop", openingHours: hours, bankHolidaysOpen: false, ...over });

beforeEach(() => vi.resetAllMocks());

describe("registration", () => {
  it("replaces the placeholder with the real definition", async () => {
    resetRegisteredAutoMessages();
    expect(getAutoMessageDefinition("out_of_hours").available).toBe(false);
    vi.resetModules();
    await import("./out-of-hours.register");
    const { getAutoMessageDefinition: fresh } = await import("../auto-messages.registry");
    const def = fresh("out_of_hours");
    expect(def).toMatchObject({ key: "out_of_hours", name: "Out-of-hours reply", delivery: "text", days: null, available: true });
    expect(def.timing(null)).toEqual({ kind: "event", text: "When a client messages while the shop is closed" });
    expect(def.checkReady).toBeTypeOf("function");
  });
});

describe("checkOutOfHoursReady", () => {
  it("is ready when the default shop branch has hours", async () => {
    list.mockResolvedValue([branch()]);
    expect(await checkOutOfHoursReady("o")).toBeNull();
  });
  it("is no_opening_hours when the default branch has none, or there are no branches", async () => {
    list.mockResolvedValue([branch({ openingHours: [] })]);
    expect(await checkOutOfHoursReady("o")).toBe("no_opening_hours");
    list.mockResolvedValue([]);
    expect(await checkOutOfHoursReady("o")).toBe("no_opening_hours");
  });
  it("uses the only shop branch when none is the default; ambiguous = not ready", async () => {
    list.mockResolvedValue([branch({ isDefault: false })]);
    expect(await checkOutOfHoursReady("o")).toBeNull();
    list.mockResolvedValue([branch({ isDefault: false }), branch({ id: "c", isDefault: false })]);
    expect(await checkOutOfHoursReady("o")).toBe("no_opening_hours");
  });
  it("does not throw when the branches cannot be read", async () => {
    list.mockRejectedValue(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await checkOutOfHoursReady("o")).toBeNull();
  });
});
