import { describe, it, expect, vi } from "vitest";

const rows = vi.hoisted(() => [
  "Others", "Zebra", "Flight Only", "Hotel Only", "Hot Tub Break", "Package Holiday", "Cruise Package",
].map((name, i) => ({ id: String(i), name })));

vi.mock("../config/database", () => ({
  db: { select: () => ({ from: () => ({ orderBy: async () => rows }) }) },
}));

import { lookupRepository } from "./lookup.repository";

describe("lookupRepository.getPackageTypes", () => {
  it("returns only the allowed package types, including Hotel Only and Flight Only", async () => {
    const names = (await lookupRepository.getPackageTypes()).map((r) => r.name);
    expect(names).toContain("Hotel Only");
    expect(names).toContain("Flight Only");
    expect(names).not.toContain("Zebra");
    expect(names).toHaveLength(6);
  });
});
