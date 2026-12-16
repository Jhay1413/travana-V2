import { lookup } from "node:dns/promises";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { AppError } from "./error-handler";

/**
 * Every range a server-side fetch must never reach. net.BlockList parses and normalises each address, so a hex form such
 * as ::ffff:7f00:1 is the same address as 127.0.0.1 and cannot slip past a textual check.
 */
const BLOCKED = new BlockList();
const BLOCKED_V4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8], // "this" network, incl. 0.0.0.0
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // benchmarking
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, incl. broadcast
];
const BLOCKED_V6: readonly (readonly [string, number])[] = [
  ["::", 96], // unspecified, ::1 and IPv4-compatible addresses (::a.b.c.d, ::7f00:1)
  ["64:ff9b::", 96], // NAT64: embeds an IPv4 address
  ["64:ff9b:1::", 48], // local-use NAT64
  ["2002::", 16], // 6to4: embeds an IPv4 address
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
];
for (const [network, prefix] of BLOCKED_V4) BLOCKED.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of BLOCKED_V6) BLOCKED.addSubnet(network, prefix, "ipv6");

/** True for loopback, private, link-local, metadata, multicast and unspecified addresses (and anything unparseable). */
export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return BLOCKED.check(ip, "ipv4");
  if (version === 6) return BLOCKED.check(ip, "ipv6");
  return true;
}

/**
 * Throws a 400 AppError unless `rawUrl` is an http(s) URL whose host resolves
 * only to public addresses. Use before the server fetches a user-influenced
 * URL; pair the request with `maxRedirects: 0` so a redirect cannot hop to an
 * internal host after this check.
 */
export async function assertPublicHttpUrl(rawUrl: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError("Image URL is not valid", 400);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError("Image URL must be http or https", 400);
  }

  // URL keeps IPv6 literals in brackets.
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new AppError("Image URL points to a private address", 400);
    return;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new AppError("Could not resolve the image host", 502);
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new AppError("Image URL points to a private address", 400);
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void;

/**
 * A DNS lookup for an HTTP agent that resolves the host ONCE, refuses it unless every answer is a public address, and
 * hands the socket that one address. Because the address that was checked is the address that is connected to, a host
 * that answers differently the second time (DNS rebinding) cannot reach an internal address.
 */
export function publicOnlyLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
      return callback(Object.assign(new Error("Image URL points to a private address"), { code: "EPRIVATEADDR" }));
    }
    const pinned = addresses[0];
    if (options && options.all) return callback(null, [pinned]);
    return callback(null, pinned.address, pinned.family);
  });
}

/** Axios `httpAgent` / `httpsAgent` that only ever connect to the public address they resolved (see publicOnlyLookup). */
export function createPublicOnlyAgents(): { httpAgent: http.Agent; httpsAgent: https.Agent } {
  return {
    httpAgent: new http.Agent({ lookup: publicOnlyLookup as never }),
    httpsAgent: new https.Agent({ lookup: publicOnlyLookup as never }),
  };
}
