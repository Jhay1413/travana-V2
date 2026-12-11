import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./out-of-hours.register", () => ({}));
vi.mock("./out-of-hours.service", () => ({ outOfHoursService: { handleSendSevenMessage: vi.fn(), handlePortalMessage: vi.fn() } }));

import { onPortalInbound, onSendSevenInbound } from "./out-of-hours.hook";
import { outOfHoursService } from "./out-of-hours.service";

const svc = vi.mocked(outOfHoursService);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("hooks never throw into the webhook or portal flow", () => {
  it("swallows a SendSeven-side failure", async () => {
    svc.handleSendSevenMessage.mockRejectedValue(new Error("db down"));
    await expect(onSendSevenInbound("o", { type: "message.received" })).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
  it("swallows a portal-side failure", async () => {
    svc.handlePortalMessage.mockRejectedValue(new Error("db down"));
    await expect(onPortalInbound("c")).resolves.toBeUndefined();
  });
  it("passes the event through and logs only when something was sent", async () => {
    svc.handleSendSevenMessage.mockResolvedValue({ status: "skipped", reason: "shop_open" });
    await onSendSevenInbound("o", { type: "message.received" });
    expect(console.log).not.toHaveBeenCalled();
    svc.handlePortalMessage.mockResolvedValue({ status: "sent" });
    await onPortalInbound("c");
    expect(svc.handlePortalMessage).toHaveBeenCalledWith("c");
    expect(console.log).toHaveBeenCalled();
  });
});
