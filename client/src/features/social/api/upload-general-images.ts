import rawAxios from "axios";
import { errorMessage } from "../lib/error-message";
import { socialPostApi, type PresignedUpload } from "./social-post.api";

/**
 * Direct-to-storage image uploads for general posts, so a photo is kept with the draft:
 *   1. POST /social-posts/general/uploads/presign (shared, authenticated client) -> one upload target per file.
 *   2. PUT the raw bytes to `uploadUrl` with a BARE axios instance: the app's baseURL, cookies and interceptors
 *      must never touch the storage request.
 * The returned `proxyUrl` is what the post stores (and later sends as an image URL when it is scheduled).
 */

/** Same list and caps as the server's presign validator. */
export const GENERAL_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const GENERAL_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const GENERAL_IMAGE_MAX_FILES = 10;

export interface UploadedGeneralImage {
  file: File;
  /** Durable URL to keep in the post's photo list. */
  url: string;
}

export interface FailedGeneralImage {
  file: File;
  reason: string;
}

export interface UploadGeneralImagesResult {
  uploaded: UploadedGeneralImage[];
  failed: FailedGeneralImage[];
}

export interface UploadProgress {
  /** Files finished (stored or failed) so far. */
  done: number;
  total: number;
}

function isImageType(type: string): boolean {
  return (GENERAL_IMAGE_TYPES as readonly string[]).includes(type);
}

/** Splits the chosen files into those that may be uploaded and those refused up front (type, size, empty). */
export function validateGeneralImages(files: readonly File[]): { valid: File[]; rejected: FailedGeneralImage[] } {
  const valid: File[] = [];
  const rejected: FailedGeneralImage[] = [];
  for (const file of files) {
    if (!isImageType(file.type)) rejected.push({ file, reason: "Only JPEG, PNG, WebP and GIF images are allowed" });
    else if (file.size <= 0) rejected.push({ file, reason: "The file is empty" });
    else if (file.size > GENERAL_IMAGE_MAX_BYTES) rejected.push({ file, reason: "Each image must be 20 MB or smaller" });
    else valid.push(file);
  }
  return { valid, rejected };
}

async function uploadBatch(batch: File[], onFileDone: () => void): Promise<UploadGeneralImagesResult> {
  let targets: PresignedUpload[];
  try {
    // The exact byte size: the presigned URL may be bound to it, so the file is also PUT untouched below.
    targets = await socialPostApi.presignGeneralImages(
      batch.map((file) => ({ filename: file.name, contentType: file.type, size: file.size })),
    );
  } catch (err) {
    const reason = errorMessage(err, "Could not start the upload");
    batch.forEach(onFileDone);
    return { uploaded: [], failed: batch.map((file) => ({ file, reason })) };
  }

  const settled = await Promise.allSettled(
    batch.map(async (file, index) => {
      try {
        await rawAxios.put(targets[index].uploadUrl, file, { headers: { "Content-Type": file.type } });
      } finally {
        onFileDone();
      }
    }),
  );

  const result: UploadGeneralImagesResult = { uploaded: [], failed: [] };
  settled.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") result.uploaded.push({ file: batch[index], url: targets[index].proxyUrl });
    else result.failed.push({ file: batch[index], reason: "The upload did not go through" });
  });
  return result;
}

/**
 * Uploads the files (at most 10 per presign request) and reports each as stored or failed, in the order given.
 * Never throws: a failure of one file or one request only lands that file in `failed`.
 */
export async function uploadGeneralImages(
  files: readonly File[],
  onProgress?: (progress: UploadProgress) => void,
): Promise<UploadGeneralImagesResult> {
  const { valid, rejected } = validateGeneralImages(files);
  const total = files.length;
  let done = rejected.length;
  onProgress?.({ done, total });
  const onFileDone = () => {
    done += 1;
    onProgress?.({ done, total });
  };

  const stored = new Map<File, string>();
  const failed = new Map<File, string>(rejected.map((r) => [r.file, r.reason]));
  for (let i = 0; i < valid.length; i += GENERAL_IMAGE_MAX_FILES) {
    const batch = await uploadBatch(valid.slice(i, i + GENERAL_IMAGE_MAX_FILES), onFileDone);
    batch.uploaded.forEach((u) => stored.set(u.file, u.url));
    batch.failed.forEach((f) => failed.set(f.file, f.reason));
  }

  return {
    uploaded: files.flatMap((file) => (stored.has(file) ? [{ file, url: stored.get(file) as string }] : [])),
    failed: files.flatMap((file) => (failed.has(file) ? [{ file, reason: failed.get(file) as string }] : [])),
  };
}
