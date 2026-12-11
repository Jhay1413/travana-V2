import { describe, expect, it } from "vitest";
import { connectionBannerModel } from "./connection-banner";

describe("connectionBannerModel", () => {
  it("shows a number chip for each connected number", () => {
    const model = connectionBannerModel("connected", [
      { id: "1", name: "Shop", number: "+44 7700 900123", state: "connected" },
      { id: "2", name: "Sales line", number: null, state: "connected" },
    ]);
    expect(model.tone).toBe("good");
    expect(model.chips).toEqual(["+44 7700 900123", "Sales line"]);
    expect(model.action).toBeNull();
  });

  it("is red with a Reconnect button to Integrations when the connection needs reconnecting", () => {
    const model = connectionBannerModel("needs_reconnect", []);
    expect(model.tone).toBe("bad");
    expect(model.action).toEqual({ label: "Reconnect", href: "/agency/integrations" });
  });

  it("offers to connect when no number is connected", () => {
    const model = connectionBannerModel("not_connected", []);
    expect(model.action?.href).toBe("/agency/integrations");
    expect(model.chips).toEqual([]);
  });

  it("has no button for states the user cannot fix", () => {
    expect(connectionBannerModel("unreachable", []).action).toBeNull();
    expect(connectionBannerModel("not_provisioned", []).action).toBeNull();
  });
});
