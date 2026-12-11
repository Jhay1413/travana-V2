import { describe, expect, it } from "vitest";
import type { MessageCentreOverview } from "../types";
import { buildHeroTiles, DASH, quietHoursText } from "./hero-tiles";

const overview: MessageCentreOverview = {
  connection: { state: "connected", numbers: [] },
  templates: { approved: 3, total: 6, pending: 1, rejected: 1 },
  automatic: { on: 4, total: 9, channel: "whatsapp", quietHours: true },
  sentThisMonth: 1284,
};

describe("buildHeroTiles", () => {
  it("shows dashes for every value while there is no overview", () => {
    const tiles = buildHeroTiles(undefined);
    expect(tiles).toHaveLength(4);
    expect(tiles.map((t) => t.value)).toEqual([DASH, DASH, DASH, DASH]);
  });

  it("builds the four tiles from the overview", () => {
    const [templates, connection, automatic, sent] = buildHeroTiles(overview);
    expect(templates).toMatchObject({ value: "3 of 6", sub: "1 waiting for Meta \u00b7 1 rejected" });
    expect(connection).toMatchObject({ label: "WhatsApp connection", value: "Connected", tone: "good" });
    expect(automatic).toMatchObject({ value: "4 of 9", sub: "Quiet hours 9pm to 8am" });
    expect(sent).toMatchObject({ label: "Sent this month", value: "1,284", sub: "" });
  });

  it("shows a dash for templates when the agency has no WhatsApp number", () => {
    const [templates] = buildHeroTiles({ ...overview, templates: null });
    expect(templates?.value).toBe(DASH);
  });

  it("marks a dropped connection as bad", () => {
    const [, connection] = buildHeroTiles({ ...overview, connection: { state: "needs_reconnect", numbers: [] } });
    expect(connection).toMatchObject({ value: "Needs reconnecting", tone: "bad", sub: "Reconnect to send templates" });
  });
});

describe("quietHoursText", () => {
  it("names the quiet hours or says sending is unrestricted", () => {
    expect(quietHoursText(true)).toBe("Quiet hours 9pm to 8am");
    expect(quietHoursText(false)).toBe("Sending at any time");
  });
});
