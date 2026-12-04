import { AppError } from "../../utils/error-handler";
import { isAcceptableSocialImageUrl, UNUSABLE_IMAGE_LABEL } from "../../utils/image-storage";

/** Wire format of one `imageOrder` entry: `existing:<mediaId>`, `url:<index into imageUrls>` or `file:<index into files>`. */
export const IMAGE_ORDER_TOKEN = /^(existing|url|file):(\d+)$/;

export type OrderToken =
  | { kind: "existing"; id: number }
  | { kind: "url"; index: number }
  | { kind: "file"; index: number };

/** One media entry in final post order, before anything is uploaded. */
export type MediaSlot =
  | { kind: "existing"; id: number }
  | { kind: "file"; file: Express.Multer.File }
  | { kind: "url"; url: string };

export function parseOrderToken(raw: string): OrderToken | null {
  const match = IMAGE_ORDER_TOKEN.exec(raw);
  if (!match) return null;
  const n = Number(match[2]);
  if (match[1] === "existing") return { kind: "existing", id: n };
  return match[1] === "url" ? { kind: "url", index: n } : { kind: "file", index: n };
}

/** Parses the multipart `imageOrder` field (a JSON array of tokens); undefined when absent or empty. */
export function parseImageOrderField(raw: unknown): string[] | undefined {
  if (typeof raw !== "string" || raw.trim() === "") return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("imageOrder must be a JSON array", 400);
  }
  if (!Array.isArray(parsed) || !parsed.every((t): t is string => typeof t === "string" && IMAGE_ORDER_TOKEN.test(t))) {
    throw new AppError("imageOrder contains an invalid entry", 400);
  }
  return parsed;
}

/**
 * Parses the multipart `existingImageIds` field (a JSON array of OnlySocials media ids). OnlySocials returns media
 * ids as strings in some responses, so numeric strings are accepted and turned into numbers: `imageOrder` tokens
 * are matched against these as numbers. Anything that is not a non-negative whole number is dropped.
 */
export function parseExistingImageIdsField(raw: unknown): number[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const ids: number[] = [];
  for (const entry of parsed) {
    const n = typeof entry === "number" ? entry : typeof entry === "string" && /^\d+$/.test(entry.trim()) ? Number(entry.trim()) : NaN;
    if (Number.isSafeInteger(n) && n >= 0 && !ids.includes(n)) ids.push(n);
  }
  return ids;
}

/**
 * Pure validation of `order` tokens against what the request actually carries.
 * Run before any upload/upscale work so a bad order fails without side effects.
 */
export function assertOrderTokens(
  order: readonly string[],
  { existingIds, fileCount, urlCount }: { existingIds: readonly number[]; fileCount: number; urlCount: number },
): void {
  const existing = new Set(existingIds);
  for (const raw of order) {
    const token = parseOrderToken(raw);
    if (!token) throw new AppError(`Invalid imageOrder entry: ${raw}`, 400);
    if (token.kind === "existing") {
      if (!existing.has(token.id)) throw new AppError(`imageOrder refers to unknown image ${token.id}`, 400);
    } else if (token.kind === "file") {
      if (token.index >= fileCount) throw new AppError(`imageOrder refers to missing file ${token.index}`, 400);
    } else if (token.index >= urlCount) {
      throw new AppError(`imageOrder refers to missing url ${token.index}`, 400);
    }
  }
}

interface BuildSlotsInput {
  existingImageIds: readonly number[];
  inputFiles: readonly Express.Multer.File[];
  inputUrls: readonly string[];
  /** Output of auto-upscale: formatted files become urls and come first in `imageUrls`. */
  prepared: { files: readonly Express.Multer.File[]; imageUrls: readonly string[] };
  order?: readonly string[];
}

/**
 * Final media list in post order. Without `order` this is the legacy layout
 * (existing, then kept files, then urls). With `order`, tokens address the items
 * as the client sent them (before auto-upscale); anything the order leaves out is
 * appended in the legacy order so no image is silently dropped.
 */
export function buildMediaSlots({ existingImageIds, inputFiles, inputUrls, prepared, order }: BuildSlotsInput): MediaSlot[] {
  if (!order) {
    return [
      ...existingImageIds.map((id): MediaSlot => ({ kind: "existing", id })),
      ...prepared.files.map((file): MediaSlot => ({ kind: "file", file })),
      ...prepared.imageUrls.map((url): MediaSlot => ({ kind: "url", url })),
    ];
  }

  // Each input url yields exactly one prepared url; the extras at the front come from formatted files.
  const derivedCount = Math.max(0, prepared.imageUrls.length - inputUrls.length);
  const kept = new Set(prepared.files);
  let derived = 0;
  const fileSlots = inputFiles.map((file): MediaSlot | null => {
    if (kept.has(file)) return { kind: "file", file };
    const url = prepared.imageUrls[derived++];
    return url === undefined ? null : { kind: "url", url };
  });
  const urlSlots = inputUrls.map((_, j): MediaSlot | null => {
    const url = prepared.imageUrls[derivedCount + j];
    return url === undefined ? null : { kind: "url", url };
  });

  const existing = new Set(existingImageIds);
  const used = new Set<string>();
  const slots: MediaSlot[] = [];
  const take = (key: string, slot: MediaSlot | null) => {
    if (!slot || used.has(key)) return;
    used.add(key);
    slots.push(slot);
  };

  for (const raw of order) {
    const token = parseOrderToken(raw);
    if (!token) throw new AppError(`Invalid imageOrder entry: ${raw}`, 400);
    if (token.kind === "existing") {
      if (!existing.has(token.id)) throw new AppError(`imageOrder refers to unknown image ${token.id}`, 400);
      take(`e${token.id}`, { kind: "existing", id: token.id });
    } else if (token.kind === "file") {
      if (token.index >= inputFiles.length) throw new AppError(`imageOrder refers to missing file ${token.index}`, 400);
      take(`f${token.index}`, fileSlots[token.index]);
    } else {
      if (token.index >= inputUrls.length) throw new AppError(`imageOrder refers to missing url ${token.index}`, 400);
      take(`u${token.index}`, urlSlots[token.index]);
    }
  }

  existingImageIds.forEach((id) => take(`e${id}`, { kind: "existing", id }));
  fileSlots.forEach((slot, i) => take(`f${i}`, slot));
  urlSlots.forEach((slot, j) => take(`u${j}`, slot));
  return slots;
}

export interface SanitizedUrlInput {
  urls: string[];
  /** Refused entries, reported back to the caller as failed images. */
  dropped: string[];
  /** The caller's `imageOrder` re-pointed at the kept urls (undefined when none was sent). */
  order: string[] | undefined;
}

/**
 * Client-supplied `imageUrls` are never refused wholesale: an entry that is not an acceptable image string (null, a
 * protocol-relative or bare-host legacy value, a proxy URL for a non-public key) is dropped and reported. `url:N`
 * tokens in `order` index into the ORIGINAL list, so they are re-pointed at the kept urls and tokens for dropped
 * urls are removed; an index past the original list is left alone so assertOrderTokens still refuses it.
 */
export function sanitizeUrlInput(rawUrls: unknown, order: readonly string[] | undefined): SanitizedUrlInput {
  const input = Array.isArray(rawUrls) ? rawUrls : [];
  const urls: string[] = [];
  const dropped: string[] = [];
  const newIndex = new Map<number, number>();
  input.forEach((entry, i) => {
    if (isAcceptableSocialImageUrl(entry)) {
      newIndex.set(i, urls.length);
      urls.push(entry);
    } else {
      dropped.push(typeof entry === "string" && entry.trim() ? entry : UNUSABLE_IMAGE_LABEL);
    }
  });
  if (!order) return { urls, dropped, order: undefined };
  const remapped: string[] = [];
  for (const raw of order) {
    const token = parseOrderToken(raw);
    if (token?.kind === "url" && token.index < input.length) {
      const mapped = newIndex.get(token.index);
      if (mapped !== undefined) remapped.push(`url:${mapped}`);
      continue;
    }
    remapped.push(raw);
  }
  return { urls, dropped, order: remapped };
}
