import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AxiosError } from "axios";

// The response interceptor's rejection handler is the unit under test; the interceptor module registers it on import.
type Rejected = (error: AxiosError) => Promise<unknown>;

const win = new EventTarget();

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", win);
});
afterEach(() => vi.unstubAllGlobals());

async function rejectedHandler(): Promise<Rejected> {
  const { default: client } = await import("./interceptors");
  const handlers = (client.interceptors.response as unknown as { handlers: ({ rejected?: Rejected } | null)[] }).handlers;
  const rejected = handlers.find((h) => h?.rejected)?.rejected;
  if (!rejected) throw new Error("no rejection handler registered");
  return rejected;
}

function failure(status: number, data: unknown): AxiosError {
  return { response: { status, data }, config: { url: "/api/v2/clients" }, message: "Request failed" } as unknown as AxiosError;
}

function listen() {
  const events: string[] = [];
  for (const name of ["billing:locked", "auth:unauthorized"]) win.addEventListener(name, () => events.push(name), { once: true });
  const detail = vi.fn();
  win.addEventListener("billing:locked", (e) => detail((e as CustomEvent).detail), { once: true });
  return { events, detail };
}

describe("response interceptor: 403 BILLING_LOCKED", () => {
  it("fires billing:locked with the lock, and still rejects with the server's message and code", async () => {
    const rejected = await rejectedHandler();
    const { events, detail } = listen();
    const data = { message: "Your agency's Travana plan is paused or unpaid.", code: "BILLING_LOCKED", billing: { status: "unpaid", pausedUntil: null, owner: false } };
    await expect(rejected(failure(403, data))).rejects.toMatchObject({ message: data.message, status: 403, code: "BILLING_LOCKED" });
    expect(events).toEqual(["billing:locked"]);
    expect(detail).toHaveBeenCalledWith({ status: "unpaid", pausedUntil: null, owner: false });
  });

  it("does not trigger a sign-in re-check (auth:unauthorized) for a lock", async () => {
    const rejected = await rejectedHandler();
    const { events } = listen();
    await rejected(failure(403, { code: "BILLING_LOCKED", billing: { status: "paused", pausedUntil: null, owner: true } })).catch(() => undefined);
    expect(events).not.toContain("auth:unauthorized");
  });

  it("ignores an ordinary 403 and a BILLING_LOCKED code on any other status", async () => {
    const rejected = await rejectedHandler();
    const { events } = listen();
    await rejected(failure(403, { message: "You do not have permission" })).catch(() => undefined);
    await rejected(failure(500, { code: "BILLING_LOCKED" })).catch(() => undefined);
    expect(events).toEqual([]);
  });
});
