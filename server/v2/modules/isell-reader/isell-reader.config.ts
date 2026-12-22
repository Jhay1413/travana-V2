import { ISELL_READER_LIMITS } from "@shared/isell-check/isell-reader.contract";

export const DEFAULT_ISELL_BASE_URL = "https://hay.isell.traveltek.net";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export interface IsellReaderConfig {
  /** Origin of iSell, no trailing slash. Its host must pass the allowlist (see isell-reader.client). */
  baseUrl: string;
  /** Loopback hosts are allowed ONLY under NODE_ENV=test or an explicit ISELL_ALLOW_LOOPBACK=1 (tests and fake servers). */
  allowLoopback: boolean;
  timeoutMs: number;
}

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

export function getIsellReaderConfig(env: NodeJS.ProcessEnv = process.env): IsellReaderConfig {
  const raw = (env.ISELL_BASE_URL ?? "").trim();
  return {
    baseUrl: (raw === "" ? DEFAULT_ISELL_BASE_URL : raw).replace(/\/+$/, ""),
    // Never in production, whatever the flag says.
    allowLoopback: env.NODE_ENV === "test" || (env.NODE_ENV !== "production" && (env.ISELL_ALLOW_LOOPBACK === "1" || env.ISELL_ALLOW_LOOPBACK === "true")),
    timeoutMs: ISELL_READER_LIMITS.requestTimeoutMs,
  };
}
