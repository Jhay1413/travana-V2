import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoMessagesView } from "../types";

const api = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn() }));
vi.mock("./auto-messages.api", () => ({ autoMessagesApi: api }));
vi.mock("./message-centre.api", () => ({ messageCentreApi: {} }));

import { autoMessagesKeys, updateAutoMessageOptions } from "./use-auto-messages";
import { messageCentreKeys } from "./use-overview";

const view: AutoMessagesView = { channel: "sms", schedulerEnabled: true, quietHours: { on: false, from: "21:00", to: "08:00" }, items: [] };

function setup() {
  const qc = new QueryClient();
  qc.setQueryData(autoMessagesKeys.list(), view);
  const observer = new MutationObserver(qc, updateAutoMessageOptions(qc));
  const channel = () => qc.getQueryData<AutoMessagesView>(autoMessagesKeys.list())?.channel;
  return { qc, observer, channel };
}

const toWhatsapp = { key: "booking_confirmation" as const, input: { channel: "whatsapp" as const } };

beforeEach(() => vi.resetAllMocks());

describe("updateAutoMessageOptions", () => {
  it("shows the new channel before the server has answered", async () => {
    let answer: (v: unknown) => void = () => undefined;
    api.update.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { observer, channel } = setup();
    const saving = observer.mutate(toWhatsapp);
    await vi.waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(channel()).toBe("whatsapp");
    answer({});
    await saving;
    expect(channel()).toBe("whatsapp");
  });

  it("puts the old channel back when the save fails", async () => {
    api.update.mockRejectedValue(new Error("boom"));
    const { observer, channel } = setup();
    await expect(observer.mutate(toWhatsapp)).rejects.toThrow("boom");
    expect(channel()).toBe("sms");
  });

  it("does not wait for the list or the tiles to be read again after a channel change", async () => {
    api.update.mockResolvedValue({});
    const { qc, observer } = setup();
    const invalidate = vi.spyOn(qc, "invalidateQueries").mockReturnValue(new Promise<void>(() => undefined));
    await observer.mutate(toWhatsapp);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: autoMessagesKeys.all });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: messageCentreKeys.overview() });
  });

  it("still waits for the list after any other change, and leaves the channel alone", async () => {
    api.update.mockResolvedValue({});
    const { qc, observer, channel } = setup();
    let release: () => void = () => undefined;
    vi.spyOn(qc, "invalidateQueries").mockReturnValue(new Promise<void>((resolve) => (release = resolve)));
    let done = false;
    const saving = observer.mutate({ key: "booking_confirmation", input: { days: 3 } }).then(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done).toBe(false);
    expect(channel()).toBe("sms");
    release();
    await saving;
    expect(done).toBe(true);
  });
});
