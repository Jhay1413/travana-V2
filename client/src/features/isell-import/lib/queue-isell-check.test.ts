import { describe, expect, it, vi } from "vitest";
import { queueIsellCheckAfterSave } from "./queue-isell-check";

const READY = { visible: true, block: null };
const deps = () => ({ request: vi.fn().mockResolvedValue({}), tell: vi.fn() });

describe("queueIsellCheckAfterSave", () => {
  it("queues the check for a saved booking with a valid HAY when iSell is ready", async () => {
    const d = deps();
    expect(await queueIsellCheckAfterSave(READY, "bk-1", "HAY-1234567", d)).toBe("queued");
    expect(d.request).toHaveBeenCalledWith("bk-1");
    expect(d.tell).not.toHaveBeenCalled();
  });

  it("does nothing, silently, with no booking id, no or a bad HAY", async () => {
    for (const [id, hay] of [[undefined, "HAY-1234567"], ["bk-1", ""], ["bk-1", "HAYS-1"], ["bk-1", null]] as const) {
      const d = deps();
      expect(await queueIsellCheckAfterSave(READY, id, hay, d)).toBe("skipped");
      expect(d.request).not.toHaveBeenCalled();
      expect(d.tell).not.toHaveBeenCalled();
    }
  });

  it("does nothing, silently, when iSell is off, not ready or not known yet", async () => {
    for (const a of [undefined, { visible: false, block: { code: "ISELL_OFF", message: "off" } }, { visible: true, block: { code: "ISELL_LOGIN_NEEDED", message: "login" } }]) {
      const d = deps();
      expect(await queueIsellCheckAfterSave(a, "bk-1", "HAY-1234567", d)).toBe("skipped");
      expect(d.request).not.toHaveBeenCalled();
      expect(d.tell).not.toHaveBeenCalled();
    }
  });

  it("a refusal (cooldown, not live) never throws: it is only mentioned", async () => {
    const d = deps();
    d.request.mockRejectedValue({ data: { message: "This booking was checked a moment ago. Try again in 10 min." } });
    expect(await queueIsellCheckAfterSave(READY, "bk-1", "HAY-1234567", d)).toBe("refused");
    expect(d.tell).toHaveBeenCalledWith("This booking was checked a moment ago. Try again in 10 min.");
  });
});
