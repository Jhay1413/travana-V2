import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { quoteApi } from "@/features/quote/api/quote.api";
import type { EnrichedQuote } from "@/features/quote/types";
import { socialPostApi, type GeneralPostItem, type TravelDeal } from "@/features/social/api/social-post.api";
import { generalItemToDeal, newGeneralDeal } from "@/features/social/lib/general-post";
import { useGeneratePost } from "@/features/social/api/use-social-post-mutations";
import { useFetchTravelDeal } from "@/features/social/api/use-social-post-queries";
import { useSocialSettings } from "@/features/social/api/use-social-settings-queries";
import { DEFAULT_SOCIAL_SETTINGS } from "@/features/social/api/social-settings.api";
import { errorMessage } from "@/features/social/lib/error-message";
import { buildGenerateParams, getFirstImage } from "@/features/social/lib/quote-card-fields";
import { timezoneLabel } from "../schedule/timezone-label";
import type { SocialPostEditorDialogProps } from "../editor";

export interface OpenEditorOptions {
  /** "YYYY-MM-DD" to pre-fill the schedule date (calendar drop). */
  scheduleDate?: string;
}

/**
 * Owns the editor dialog's state for the grid: which quote is open, its deal, and the
 * generate flow. Spread `editorProps` onto a single `SocialPostEditorDialog`.
 */
export function usePostEditorState() {
  const { toast } = useToast();
  const generatePost = useGeneratePost();
  const fetchTravelDeal = useFetchTravelDeal();
  // Bumped on every open/generate/regenerate and on close; a response whose token no longer matches is stale.
  const requestRef = useRef(0);
  const { data: settings } = useSocialSettings();
  const resolved = settings ?? DEFAULT_SOCIAL_SETTINGS;

  const [previewQuote, setPreviewQuote] = useState<EnrichedQuote | null>(null);
  const [previewDeal, setPreviewDeal] = useState<TravelDeal | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  // Date a post was dropped on (calendar); pre-fills the editor's schedule date.
  const [scheduleDate, setScheduleDate] = useState<string | undefined>(undefined);

  // A response that lands after the grid is gone must not open anything.
  useEffect(
    () => () => {
      requestRef.current += 1;
    },
    [],
  );

  const close = useCallback(() => {
    requestRef.current += 1;
    setPreviewQuote(null);
    setPreviewDeal(null);
    setIsGenerating(false);
    setScheduleDate(undefined);
  }, []);

  const runGenerate = useCallback(
    async (quote: EnrichedQuote): Promise<TravelDeal | null> => {
      const params = buildGenerateParams(quote);
      if ("error" in params) {
        toast({ title: params.error, variant: "destructive" });
        return null;
      }
      try {
        return await generatePost.mutateAsync(params);
      } catch (err) {
        toast({ title: errorMessage(err, "Failed to generate post"), variant: "destructive" });
        return null;
      }
    },
    [generatePost, toast],
  );

  /** Opens the editor on a quote that has no post yet and fills it with Luna's draft. */
  const generate = useCallback(
    async (quote: EnrichedQuote): Promise<void> => {
      if ("error" in buildGenerateParams(quote)) {
        await runGenerate(quote);
        return;
      }
      const token = ++requestRef.current;
      setPreviewQuote(quote);
      setPreviewDeal(null);
      setIsGenerating(true);
      const deal = await runGenerate(quote);
      if (requestRef.current !== token) return;
      setIsGenerating(false);
      if (deal) setPreviewDeal(deal);
      else setPreviewQuote(null);
    },
    [runGenerate],
  );

  /** Opens the editor on a quote's existing post; `options.scheduleDate` ("YYYY-MM-DD") pre-fills the schedule date. */
  const openEditor = useCallback(
    async (quote: EnrichedQuote, options?: OpenEditorOptions): Promise<void> => {
      const token = ++requestRef.current;
      setScheduleDate(options?.scheduleDate);
      setPreviewQuote(quote);
      setPreviewDeal(null);
      setIsGenerating(false);
      try {
        const deal = await fetchTravelDeal(quote.id);
        if (requestRef.current !== token) return;
        if (deal) setPreviewDeal(deal);
      } catch (err) {
        if (requestRef.current !== token) return;
        toast({ title: "Could not load the post", description: errorMessage(err, "Try again."), variant: "destructive" });
        setPreviewQuote(null);
      }
    },
    [toast, fetchTravelDeal],
  );

  /** Opens the editor on a new general post. No row is created: that happens on the first Save draft / Schedule. */
  const openNewGeneral = useCallback((): void => {
    requestRef.current += 1;
    setScheduleDate(undefined);
    setPreviewQuote(null);
    setIsGenerating(false);
    setPreviewDeal(newGeneralDeal());
  }, []);

  /** Opens the editor on an existing general post (from its card, the calendar or the drafts tray). */
  const openGeneral = useCallback((post: GeneralPostItem, options?: OpenEditorOptions): void => {
    requestRef.current += 1;
    setScheduleDate(options?.scheduleDate);
    setPreviewQuote(null);
    setIsGenerating(false);
    setPreviewDeal(generalItemToDeal(post));
  }, []);

  /**
   * Opens the editor on a general post fetched by id (the `?schedule=` deep link). Uses the same stale check as
   * openEditor: if anything else opened or closed the editor meanwhile, the late response is dropped. A failure
   * (404 for a deleted post or one outside the caller's scope) shows a toast.
   */
  const openGeneralById = useCallback(
    async (id: string): Promise<void> => {
      const token = ++requestRef.current;
      try {
        const post = await socialPostApi.getGeneral(id);
        if (requestRef.current !== token) return;
        openGeneral(post);
      } catch (err) {
        if (requestRef.current !== token) return;
        toast({ title: "Could not find that post", description: errorMessage(err, "It may have been deleted."), variant: "destructive" });
      }
    },
    [openGeneral, toast],
  );

  /**
   * Opens the editor on a social quote fetched by id (the `?scheduleQuote=` deep link from Community Posts). Same
   * stale/unmount protection as openGeneralById; a 404 (deleted or outside the caller's scope) shows a toast.
   */
  const openQuoteById = useCallback(
    async (id: string): Promise<void> => {
      const token = ++requestRef.current;
      try {
        const quote = await quoteApi.getFreeQuoteById(id);
        if (requestRef.current !== token) return;
        await openEditor(quote);
      } catch (err) {
        if (requestRef.current !== token) return;
        toast({ title: "Could not find that post", description: errorMessage(err, "It may have been deleted."), variant: "destructive" });
      }
    },
    [openEditor, toast],
  );

  const onRegenerate = useCallback(async (): Promise<void> => {
    if (!previewQuote) return;
    const token = ++requestRef.current;
    const deal = await runGenerate(previewQuote);
    if (requestRef.current !== token) return;
    if (deal) setPreviewDeal(deal);
  }, [previewQuote, runGenerate]);

  const editorProps = useMemo<SocialPostEditorDialogProps>(
    () => ({
      open: !!previewQuote || !!previewDeal,
      onOpenChange: (open: boolean) => {
        if (!open) close();
      },
      travelDeal: previewDeal,
      quoteImageUrl: previewQuote ? getFirstImage(previewQuote) : null,
      isGenerating,
      quoteId: previewQuote?.id ?? null,
      timeShortcuts: resolved.timeShortcuts,
      timezoneLabel: timezoneLabel(resolved.timezone),
      initialViewLink: resolved.defaultViewLink,
      initialPriceBadge: resolved.defaultPriceBadge,
      initialScheduleDate: scheduleDate,
      onRegenerate,
    }),
    [previewQuote, previewDeal, isGenerating, scheduleDate, resolved, close, onRegenerate],
  );

  return {
    editorProps,
    generate,
    openEditor,
    openNewGeneral,
    openGeneral,
    openGeneralById,
    openQuoteById,
    /** Id of the quote currently being generated, for per-card spinners. */
    generatingQuoteId: isGenerating ? (previewQuote?.id ?? null) : null,
  };
}
