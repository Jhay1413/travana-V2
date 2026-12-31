import { z } from "zod";

/** True for an absolute URL using one of the given protocols (rejects javascript:, data:, bare domains). */
export function hasProtocol(value: string, protocols: readonly string[]): boolean {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** A website field: blank, or an http(s) URL (rejects javascript:, ftp:, bare domains). */
export const websiteSchema = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || hasProtocol(v, ["http:", "https:"]), "Website must be a valid http(s) URL, for example https://example.com");
