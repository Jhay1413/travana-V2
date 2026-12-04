import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { upscaleJobKeys, useUpscaleJobs } from "@/features/image-upscale";
import { socialPostApi } from "@/features/social/api/social-post.api";
import type { UrlImage } from "./editor.types";
import { preformatCandidates, preformatStatus, type PreformatStatus } from "./preformat-status";

/** Waits for the tiles to measure their size, and for quick tick/untick bursts, before asking the server. */
export const PREFORMAT_DEBOUNCE_MS = 600;

interface UsePreformatImagesArgs {
  open: boolean;
  quoteId?: string | null;
  urlImages: readonly UrlImage[];
}

/**
 * Formats the ticked gallery images in the background while the user keeps editing. The server queues a job per
 * image that has no finished copy yet (idempotent), so asking again is harmless; each url is asked about once per
 * editor session. Progress comes from the existing job list (SSE-patched, polled while jobs run). Any failure is
 * silent: scheduling still formats whatever is missing, just more slowly.
 */
export function usePreformatImages({ open, quoteId, urlImages }: UsePreformatImagesArgs): PreformatStatus {
  const queryClient = useQueryClient();
  const asked = useRef<Set<string>>(new Set());
  const [requested, setRequested] = useState<ReadonlySet<string>>(new Set());
  const jobs = useUpscaleJobs(quoteId, open);
  // Stable across renders where nothing relevant changed, so the effect below does not re-arm on every size update.
  const candidateKey = preformatCandidates(urlImages).join("\n");
  const candidates = useMemo(() => (candidateKey ? candidateKey.split("\n") : []), [candidateKey]);

  useEffect(() => {
    if (!open) {
      asked.current = new Set();
      setRequested(new Set());
    }
  }, [open, quoteId]);

  useEffect(() => {
    if (!open || !quoteId) return;
    const fresh = candidates.filter((url) => !asked.current.has(url));
    if (fresh.length === 0) return;
    const timer = setTimeout(() => {
      fresh.forEach((url) => asked.current.add(url));
      setRequested((prev) => new Set([...prev, ...fresh]));
      socialPostApi
        .preformatImages(quoteId, fresh)
        .catch((err: unknown) => console.warn("[social] background formatting not queued:", err))
        .finally(async () => {
          // Drop the "requested" marker only once the job list shows the new jobs, so the note does not blink off.
          await queryClient.invalidateQueries({ queryKey: upscaleJobKeys.byQuote(quoteId) }).catch(() => undefined);
          setRequested((prev) => new Set([...prev].filter((url) => !fresh.includes(url))));
        });
    }, PREFORMAT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, quoteId, candidates, queryClient]);

  return useMemo(() => preformatStatus(urlImages, jobs.data ?? [], requested), [urlImages, jobs.data, requested]);
}
