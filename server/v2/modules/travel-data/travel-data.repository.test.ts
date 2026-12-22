import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { travelDataRepository } from "./travel-data.repository";
import { renderWhere, resetCapture, setRows, whereCalls } from "../../test/capture-db";

beforeEach(() => resetCapture());

describe("hotels query", () => {
  it("scopes to a resort, searches literally and filters hidden / missing data", async () => {
    setRows([{ n: 0 }]);
    await travelDataRepository.hotels({ resortId: "r1", search: "100%", filter: "hidden", page: 1, pageSize: 25 });
    const { text, params } = renderWhere(0);
    expect(text).toContain('"resorts_id"');
    expect(text).toContain('"is_active" = $');
    expect(params).toContain("%100\\%%");
    expect(params).toContain("r1");
  });

  it("no_boards and no_rooms use NOT EXISTS on the link tables", async () => {
    setRows([{ n: 0 }]);
    await travelDataRepository.hotels({ filter: "no_boards", page: 1, pageSize: 10 });
    await travelDataRepository.hotels({ filter: "no_rooms", page: 1, pageSize: 10 });
    expect(renderWhere(0).text).toContain("accommodation_board_basis");
    expect(renderWhere(2).text).toContain("accommodation_room_type");
  });

  it("missing combines no stars, no boards and no rooms; five matches 5 stars", async () => {
    setRows([{ n: 0 }]);
    await travelDataRepository.hotels({ filter: "missing", page: 1, pageSize: 10 });
    await travelDataRepository.hotels({ filter: "five", page: 1, pageSize: 10 });
    const missing = renderWhere(0);
    expect(missing.text).toContain("is null");
    expect(missing.text).toContain("accommodation_board_basis");
    expect(missing.text).toContain("accommodation_room_type");
    expect(renderWhere(2).params).toContain(5);
  });

  it("unused looks at quotes, bookings and enquiries, scoped to the agency when given", async () => {
    setRows([{ n: 0 }]);
    await travelDataRepository.hotels({ filter: "unused", orgId: "org-a", page: 1, pageSize: 10 });
    await travelDataRepository.hotels({ filter: "unused", page: 1, pageSize: 10 });
    const scoped = renderWhere(0);
    expect(scoped.text).toContain("quote_accomodation");
    expect(scoped.text).toContain("booking_accomodation");
    expect(scoped.text).toContain("enquiry_accomodation");
    expect(scoped.params).toContain("org-a");
    expect(renderWhere(2).params).not.toContain("org-a");
  });

  it("an unfiltered list has no WHERE", async () => {
    setRows([{ n: 0 }]);
    await travelDataRepository.hotels({ filter: "all", page: 1, pageSize: 10 });
    expect(whereCalls.every((w) => w === undefined)).toBe(true);
  });
});

describe("missing-details counts", () => {
  it("counts hotels under each resort that miss stars, boards or rooms", async () => {
    setRows([{ id: "r1", n: 2 }]);
    const map = await travelDataRepository.missingHotelCountsByResort(["r1"]);
    expect(map.get("r1")).toBe(2);
    const { text } = renderWhere(0);
    expect(text).toContain("is null");
    expect(text).toContain("accommodation_board_basis");
    expect(text).toContain("accommodation_room_type");
  });

  it("returns nothing without resorts", async () => {
    expect((await travelDataRepository.missingHotelCountsByResort([])).size).toBe(0);
  });
});

describe("search", () => {
  it("matches names literally at every level", async () => {
    setRows([]);
    await travelDataRepository.search("a_b", 5);
    expect(whereCalls).toHaveLength(4);
    expect(renderWhere(0).params).toContain("%a\\_b%");
  });
});
