import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import dns from "node:dns";
import { createPublicOnlyAgents, isPrivateAddress, publicOnlyLookup } from "./safe-fetch-url";

type Answer = Array<{ address: string; family: number }>;

function stubDns(answer: Answer | Error) {
  return vi.spyOn(dns, "lookup").mockImplementation(((_host: string, _opts: unknown, cb: (e: Error | null, a?: Answer) => void) => {
    if (answer instanceof Error) cb(answer);
    else cb(null, answer);
  }) as never);
}

afterEach(() => vi.restoreAllMocks());

describe("publicOnlyLookup (DNS rebinding guard)", () => {
  const run = (options: dns.LookupOptions) =>
    new Promise<{ err: Error | null; address?: unknown; family?: number }>((resolve) =>
      publicOnlyLookup("host.test", options, (err, address, family) => resolve({ err, address, family })),
    );

  it("pins the first public address (single answer)", async () => {
    stubDns([{ address: "93.184.216.34", family: 4 }, { address: "93.184.216.35", family: 4 }]);
    expect(await run({})).toMatchObject({ err: null, address: "93.184.216.34", family: 4 });
  });
  it("pins one address in the all:true shape too", async () => {
    stubDns([{ address: "93.184.216.34", family: 4 }, { address: "93.184.216.35", family: 4 }]);
    expect(await run({ all: true })).toMatchObject({ err: null, address: [{ address: "93.184.216.34", family: 4 }] });
  });
  it.each(["10.0.0.5", "127.0.0.1", "169.254.169.254", "192.168.1.1", "::1", "fd12::1"])("refuses a host that resolves to %s", async (ip) => {
    stubDns([{ address: ip, family: ip.includes(":") ? 6 : 4 }]);
    const { err } = await run({});
    expect(err?.message).toMatch(/private address/);
  });
  it("refuses when any one of several answers is private", async () => {
    stubDns([{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }]);
    expect((await run({})).err).not.toBeNull();
  });
  it("passes a lookup failure through", async () => {
    stubDns(new Error("ENOTFOUND"));
    expect((await run({})).err?.message).toBe("ENOTFOUND");
  });
});

describe("isPrivateAddress: alternative spellings of internal addresses", () => {
  it.each([
    "::ffff:7f00:1", // hex IPv4-mapped 127.0.0.1
    "::ffff:a9fe:a9fe", // hex IPv4-mapped 169.254.169.254 (cloud metadata)
    "::ffff:0a00:0001", // hex IPv4-mapped 10.0.0.1
    "::ffff:127.0.0.1",
    "::7f00:1", // IPv4-compatible 127.0.0.1
    "::a9fe:a9fe", // IPv4-compatible metadata address
    "::127.0.0.1",
    "0:0:0:0:0:0:0:1",
    "64:ff9b::7f00:1", // NAT64 of 127.0.0.1
    "64:ff9b::a9fe:a9fe",
    "64:ff9b::10.0.0.1",
    "2002:7f00:1::", // 6to4 of 127.0.0.1
    "224.0.0.1", // multicast
    "239.255.255.250",
    "ff02::1", // IPv6 multicast
    "ff00::",
    "198.18.0.1", // benchmarking range
    "198.19.255.255",
    "255.255.255.255",
  ])("blocks %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "198.17.255.255", "198.20.0.1", "223.255.255.255", "::ffff:808:808", "2606:4700:4700::1111", "2001:4860:4860::8888"])(
    "still allows public %s",
    (ip) => {
      expect(isPrivateAddress(ip)).toBe(false);
    },
  );
});

describe("createPublicOnlyAgents", () => {
  it("returns http and https agents", () => {
    const { httpAgent, httpsAgent } = createPublicOnlyAgents();
    expect(httpAgent.constructor.name).toBe("Agent");
    expect(httpsAgent.constructor.name).toBe("Agent");
  });
});
