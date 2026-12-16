import { useState, useRef, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  useCreateGeneralPost,
  useSavePost,
  useScheduleOnOnlySocials,
  useRescheduleOnOnlySocials,
} from "@/features/social/api/use-social-post-mutations";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/features/social/lib/error-message";
import { toOnlySocialsBody, onlySocialsPlainLength } from "@shared/social-post-body";
import { useSocialAccounts } from "@/features/social/api/use-social-settings-queries";
import { AlertTriangle, Clock, Send, Sparkles } from "lucide-react";
import { editorHtmlToPost, postToEditorHtml } from "@/lib/post-editor-html";
import { browserTimezoneLabel, combineLocal, scheduleToLocal, splitLocal } from "@/features/social/lib/schedule-time";
import { buildSaveTextPayload, shouldPreSaveText } from "./save-payload";
import { buildCreateGeneralPayload, communitySourceWarningText, generalEmptyReason, isGeneralDeal, GENERAL_POST_LABEL } from "@/features/social/lib/general-post";
import { PostContentForm } from "./post-content-form";
import { InternalNameField } from "./internal-name-field";
import { createOnce } from "@/features/social/lib/create-once";
import { createEditorSeed } from "@/features/social/lib/editor-seed";
import { FacebookOptionsCard } from "./facebook-options-card";
import { PlatformPicker } from "./platform-picker";
import {
  platformsSentence,
  scheduleBlockReason,
  seedSelection,
  selectedPlatforms,
  selectionSignature,
  toggleAccount,
} from "./platform-selection";
import { PostImagesGrid } from "./post-images-grid";
import { PostPreviewPanel } from "./post-preview-panel";
import { PostEditorFooter } from "./post-editor-footer";
import { isDirtySnapshot, type EditorSnapshot } from "./dirty-check";
import { usePostImages, urlSortKey } from "./use-post-images";
import { usePreformatImages } from "./use-preformat-images";
import { buildOrderedUpload } from "./image-order";
import type { SocialPostEditorDialogProps } from "./editor.types";

const DEFAULT_TIME = "09:00";
const imagesLabel = (n: number) => `${n} image${n === 1 ? "" : "s"}`;
const uploadedFilesNote = (n: number) =>
  `${n} newly uploaded file${n === 1 ? " is" : "s are"} NOT kept in a draft. Add ${n === 1 ? "it" : "them"} again when you schedule.`;

export function SocialPostEditorDialog({
  open,
  onOpenChange,
  travelDeal,
  quoteImageUrl,
  isGenerating,
  quoteId,
  timeShortcuts = [],
  timezoneLabel,
  initialViewLink = true,
  initialPriceBadge = true,
  initialScheduleDate,
  pageName,
  onRegenerate,
  onSavedDraft,
}: SocialPostEditorDialogProps) {
  const { toast } = useToast();
  const savePost = useSavePost();
  const createGeneralPost = useCreateGeneralPost();
  const scheduleOnOnlySocials = useScheduleOnOnlySocials();
  const rescheduleOnOnlySocials = useRescheduleOnOnlySocials();
  const postRef = useRef<HTMLDivElement>(null);
  const editorSeed = useRef(createEditorSeed());
  const previewFrame = useRef(0);
  const [scheduleOn, setScheduleOn] = useState(true);
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState(DEFAULT_TIME);
  const [viewLink, setViewLink] = useState(initialViewLink);
  const [priceBadge, setPriceBadge] = useState(initialPriceBadge);
  const [previewHtml, setPreviewHtml] = useState("");
  const [internalName, setInternalName] = useState("");
  // Id of the row a new general post got on its first save, kept so a retry after a failure never creates a second one.
  const createRunner = useRef(createOnce<string>());
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // What was loaded, for the unsaved-changes guard.
  const baseline = useRef<Pick<EditorSnapshot, "post" | "schedule" | "name"> | null>(null);
  const baselineImages = useRef<string | null>(null);
  const accountsQuery = useSocialAccounts(open && !!travelDeal, travelDeal?.id);
  const accounts = accountsQuery.data?.accounts ?? [];
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  // Which deal the selection was seeded for, so a later account-list refresh never overwrites the user's ticks.
  const seededFor = useRef<string | null>(null);
  const baselineAccounts = useRef<string | null>(null);

  // A general post has no quote: no Luna, no quote link or price badge, and its photos are stored with it.
  const isGeneral = isGeneralDeal(travelDeal);
  const isScheduled = !!travelDeal?.onlySocialsId;
  // Still waiting to go out: saving the text also updates the post on OnlySocials. Once posted it is local only.
  const isPending = isScheduled && !!travelDeal?.postSchedule && new Date(travelDeal.postSchedule).getTime() > Date.now();
  const images = usePostImages({ open, travelDeal, quoteId, quoteImageUrl, isScheduled, isGeneral });
  const isBusy =
    savePost.isPending || createGeneralPost.isPending || scheduleOnOnlySocials.isPending || rescheduleOnOnlySocials.isPending || images.isUploading;
  const { imageOrder, formatCount, signature, imagesLoaded } = images;
  // Ticked gallery images are formatted in the background; at schedule time only the rest is left to do.
  const preformat = usePreformatImages({ open, quoteId, urlImages: images.urlImages });
  const stillToFormat = Math.max(0, formatCount - preformat.readyMeasured);

  const platforms = selectedPlatforms(accounts, selectedIds);
  const blockReason = accountsQuery.data
    ? scheduleBlockReason({
        accounts,
        ids: selectedIds,
        imageCount: imageOrder.length,
        captionLength: onlySocialsPlainLength(toOnlySocialsBody(previewHtml)),
      })
    : accountsQuery.isError
      ? "Couldn't load connected accounts."
      : "Loading connected accounts…";

  const scheduleValue = () => (scheduleDate ? `${scheduleDate}T${scheduleTime}` : "");
  const currentPost = () => editorHtmlToPost(postRef.current?.innerHTML ?? "");

  useEffect(() => {
    if (!travelDeal || isGenerating) return;
    const { date, time } = splitLocal(scheduleToLocal(travelDeal.postSchedule));
    // An already-scheduled post keeps its own date; otherwise use the date the post was dropped on.
    const prefill = date || initialScheduleDate || "";
    setScheduleDate(prefill);
    setScheduleTime(time || DEFAULT_TIME);
    const name = isGeneralDeal(travelDeal) ? travelDeal.title : "";
    setInternalName(name);
    createRunner.current.reset();
    // The editor may not be mounted yet (a general post opens the portalled dialog in this same commit), so the
    // text is written, and the baseline/preview read back, as soon as the editable element exists.
    editorSeed.current.request(postToEditorHtml(travelDeal.post || ""), () => {
      const post = currentPost();
      setPreviewHtml(post);
      baseline.current = {
        post,
        name,
        schedule: prefill ? `${prefill}T${time || DEFAULT_TIME}` : "",
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [travelDeal, isGenerating]);

  useEffect(() => {
    if (open) {
      setViewLink(initialViewLink);
      setPriceBadge(initialPriceBadge);
    } else {
      baseline.current = null;
      baselineImages.current = null;
      baselineAccounts.current = null;
      seededFor.current = null;
      setScheduleOn(true);
    }
  }, [open, initialViewLink, initialPriceBadge]);

  // A different deal (e.g. after a Luna regenerate) has its own image set: re-baseline.
  const dealId = travelDeal?.id;
  useEffect(() => {
    baselineImages.current = null;
  }, [dealId]);

  // Snapshot the image selection once everything has loaded.
  useEffect(() => {
    if (open && imagesLoaded && baselineImages.current === null) baselineImages.current = signature;
  }, [open, imagesLoaded, signature]);

  // Seed the ticked accounts once per deal, as soon as both the deal and the account list are known.
  useEffect(() => {
    if (!open || !travelDeal || isGenerating || !accountsQuery.data) return;
    if (seededFor.current === travelDeal.id) return;
    seededFor.current = travelDeal.id;
    const ids = seedSelection({
      accounts: accountsQuery.data.accounts,
      stored: travelDeal.only_socials_targets,
      hasOnlySocialsPost: !!travelDeal.onlySocialsId,
    });
    setSelectedIds(ids);
    baselineAccounts.current = selectionSignature(ids);
  }, [open, travelDeal, isGenerating, accountsQuery.data]);

  useEffect(() => () => cancelAnimationFrame(previewFrame.current), []);

  const handleEditorInput = () => {
    if (previewFrame.current) return;
    previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = 0;
      setPreviewHtml(currentPost());
    });
  };

  const isDirty = () => {
    if (!travelDeal || !baseline.current) return false;
    return isDirtySnapshot(
      { ...baseline.current, images: baselineImages.current, accounts: baselineAccounts.current },
      { post: currentPost(), name: isGeneral ? internalName : "", schedule: scheduleValue(), images: signature, accounts: selectionSignature(selectedIds) },
    );
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && !isGenerating && isDirty()) {
      setConfirmDiscard(true);
      return;
    }
    onOpenChange(next);
  };

  /** The post's id; a new general post gets its row here, on the first Save draft / Schedule (never before). */
  const resolveDealId = async (): Promise<string | null> => {
    if (!travelDeal) return null;
    if (travelDeal.id) return travelDeal.id;
    try {
      // Shared by every caller: two quick activations (or Save draft then Schedule) make one row.
      return await createRunner.current.run(async () => {
        const created = await createGeneralPost.mutateAsync(buildCreateGeneralPayload({ name: internalName, post: currentPost() }));
        return created.id;
      });
    } catch (err) {
      toast({ title: "Could not create the post", description: errorMessage(err, "Try again."), variant: "destructive" });
      return null;
    }
  };

  const handleSaveDraft = async () => {
    if (!travelDeal) return;
    const dealId = await resolveDealId();
    if (!dealId) return;
    try {
      // A scheduled post keeps its accounts until it is rescheduled; only a draft remembers the ticks.
      const accountIds = accountsQuery.data ? selectedIds : [];
      await savePost.mutateAsync({
        id: dealId,
        isGeneral,
        data: buildSaveTextPayload({
          title: isGeneral ? internalName.trim() : undefined,
          post: currentPost(),
          postSchedule: travelDeal.postSchedule,
          isPending,
          isScheduled,
          accountIds,
          // Only once the gallery has loaded (a failed load must never wipe the saved list).
          postImages: images.savedImageList,
          baselineCover: images.baselineCover,
        }),
      });
    } catch (err) {
      const msg = errorMessage(err, isPending ? "Couldn't update the scheduled post on Facebook/Instagram — nothing was changed" : "Failed to save post");
      // The server saves the text before it checks the accounts, and says so in its message.
      const textKept = msg.startsWith("Your text was saved");
      toast({ title: textKept ? "Text saved, accounts not saved" : "Save failed", description: msg, variant: "destructive" });
      return;
    }
    // Uploaded files exist only in this browser tab; say so rather than letting them vanish on close.
    const filesNote = images.pendingFiles.length > 0 ? uploadedFilesNote(images.pendingFiles.length) : null;
    if (isPending) {
      toast({ title: "Scheduled post updated", description: ["The new text is saved here and on the scheduled post. Its date, time, accounts and images are unchanged.", filesNote].filter(Boolean).join("\n") });
    } else if (isScheduled) {
      toast({ title: "Text saved", description: ["This post has already gone out, so only the text kept here was changed.", filesNote].filter(Boolean).join("\n") });
    } else {
      toast({
        title: "Draft saved",
        description: ["Find it under Drafts. The order and selection of your photos are kept.", filesNote].filter(Boolean).join("\n"),
        variant: filesNote ? "destructive" : undefined,
      });
    }
    onSavedDraft?.();
    onOpenChange(false);
  };

  const handleSaveAndSchedule = async () => {
    if (!travelDeal) return;
    if (!scheduleOn || !scheduleDate || !scheduleTime) {
      toast({ title: "Please select a schedule date and time", variant: "destructive" });
      return;
    }
    if (blockReason) {
      toast({ title: "Can not schedule yet", description: blockReason, variant: "destructive" });
      return;
    }
    const emptyReason = isGeneral
      ? generalEmptyReason({ plainTextLength: onlySocialsPlainLength(toOnlySocialsBody(currentPost())), imageCount: imageOrder.length })
      : null;
    if (emptyReason) {
      toast({ title: "Can not schedule yet", description: emptyReason, variant: "destructive" });
      return;
    }
    const dealId = await resolveDealId();
    if (!dealId) return;

    const currentHtml = currentPost();
    // Two representations of the same moment:
    //  - postScheduleLocal: the raw wall-clock the user picked. OnlySocials stores
    //    date/time verbatim (no timezone), so it must get this unconverted.
    //  - postScheduleUtc: the absolute UTC instant, stored in the DB so the
    //    dashboard's date filters and timezone-correct display work.
    const { local: postScheduleLocal, utcIso: postScheduleUtc } = combineLocal(scheduleDate, scheduleTime);
    // One ordered list goes to the server: the three multipart lists plus tokens that interleave them.
    // The server formats every selected image to 1080×1080 while scheduling.
    const upload = buildOrderedUpload(imageOrder);

    // A pending post is not pre-saved: the reschedule request below carries the text and the server saves it
    // once OnlySocials accepted it, so the text is not pushed to OnlySocials twice.
    if (shouldPreSaveText(isPending)) {
      try {
        await savePost.mutateAsync({
          id: dealId,
          isGeneral,
          data: {
            post: currentHtml,
            // A general post also keeps its name and photos, so they survive even if the schedule request then fails.
            ...(isGeneral ? { title: internalName.trim(), ...(images.savedImageList ? { postImages: images.savedImageList } : {}) } : {}),
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to save post";
        toast({ title: "Save failed", description: msg, variant: "destructive" });
        return;
      }
    }

    try {
      const formData = new FormData();
      formData.append("postSchedule", postScheduleUtc);
      formData.append("postScheduleLocal", postScheduleLocal);
      formData.append("existingImageIds", JSON.stringify(upload.existingIds));
      formData.append("imageUrls", JSON.stringify(upload.urls));
      formData.append("imageOrder", JSON.stringify(upload.tokens));
      formData.append("accountIds", JSON.stringify(selectedIds));
      upload.files.forEach((file) => formData.append("files", file));

      let result;
      if (isScheduled) {
        formData.append("postContent", currentHtml);
        result = await rescheduleOnOnlySocials.mutateAsync({ id: dealId, formData });
      } else {
        result = await scheduleOnOnlySocials.mutateAsync({ id: dealId, formData });
      }
      const failedImages = result.failedImageUrls ?? [];
      const formattedCount = result.autoUpscale?.upscaled.length ?? 0;
      const upscaledCount = result.autoUpscale?.upscaled.filter((i) => i.upscaled).length ?? 0;
      const atOriginalSize =
        result.autoUpscale?.skipped.filter((s) => s.reason === "failed" || s.reason === "timeout").length ?? 0;
      const originalSizeNote =
        atOriginalSize > 0
          ? `${atOriginalSize} image${atOriginalSize === 1 ? " was" : "s were"} posted at original size`
          : null;
      if (failedImages.length > 0) {
        toast({
          title: `Post ${isScheduled ? "rescheduled" : "scheduled"}, but ${failedImages.length} image${failedImages.length > 1 ? "s" : ""} failed to upload`,
          description: ["Reopen the post and reschedule to retry the missing images.", originalSizeNote]
            .filter(Boolean)
            .join("\n"),
          variant: "destructive",
        });
      } else {
        const done = isScheduled ? "Post updated and rescheduled on OnlySocials" : "Post saved and scheduled on OnlySocials";
        toast({
          title:
            formattedCount > 0
              ? `${isScheduled ? "Rescheduled" : "Scheduled"} · ${imagesLabel(formattedCount)} formatted (${upscaledCount} upscaled)`
              : done,
          description: [formattedCount > 0 ? done : null, originalSizeNote].filter(Boolean).join("\n") || undefined,
        });
      }
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to push to OnlySocials";
      toast({ title: "OnlySocials error", description: msg, variant: "destructive" });
    }
  };

  const familyMatch = /for a Family of (3|4)/.exec(previewHtml || travelDeal?.post || "");
  const priceLabel = travelDeal?.price
    ? familyMatch
      ? `From £${travelDeal.price} for a Family of ${familyMatch[1]}`
      : `From £${travelDeal.price} pp`
    : null;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="flex h-[min(92vh,952px)] max-w-[1260px] flex-col gap-0 overflow-hidden rounded-2xl border-0 bg-white p-0 shadow-2xl"
          data-testid="dialog-social-post-preview"
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-6 py-4 pr-14">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Send className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-lg font-bold" data-testid="text-dialog-title">
                {isGenerating ? "Generating Post..." : "Social Post Editor"}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                {platformsSentence(platforms)} Check the preview, pick a time, then schedule or save a draft.
              </DialogDescription>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {isGeneral && (
                <span className="inline-flex items-center whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-[3px] text-[11.5px] font-semibold text-[#1F2937]" data-testid="badge-general-post">
                  {GENERAL_POST_LABEL}
                </span>
              )}
              {isScheduled && (
                <div className="flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1.5 text-xs font-semibold text-green-700">
                  <Clock className="h-3.5 w-3.5" />
                  Scheduled
                </div>
              )}
            </div>
          </div>

          {isGenerating ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-5" data-testid="loading-generate-post">
              <div className="relative">
                <div className="absolute inset-0 animate-ping rounded-full bg-blue-500/20" />
                <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-slate-900">
                  <Sparkles className="h-7 w-7 animate-pulse text-white" />
                </div>
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-slate-800">Generating your post...</p>
                <p className="mt-1 text-xs text-slate-400">Luna is writing your post</p>
              </div>
            </div>
          ) : travelDeal ? (
            <>
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
                <div className="shrink-0 border-b border-slate-200 bg-slate-50 p-5 md:w-[440px] md:overflow-y-auto md:border-b-0 md:border-r">
                  <PostPreviewPanel
                    previewHtml={previewHtml}
                    images={images.previewImages}
                    title={isGeneral ? "" : travelDeal.title}
                    pageName={pageName}
                    priceLabel={isGeneral ? null : priceLabel}
                    showViewLink={viewLink && !isGeneral}
                    showPriceBadge={priceBadge && !isGeneral}
                    generalPost={isGeneral}
                    platforms={platforms}
                    instagramName={accounts.find((a) => selectedIds.includes(a.id) && a.platform === "instagram")?.name}
                  />
                </div>
                <div className="flex flex-1 flex-col gap-4 p-6 md:overflow-y-auto">
                  {communitySourceWarningText(travelDeal.communitySourceWarning) && (
                    <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-amber-700" data-testid="warning-community-source">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {communitySourceWarningText(travelDeal.communitySourceWarning)}
                    </p>
                  )}
                  {isGeneral && <InternalNameField value={internalName} onChange={setInternalName} />}
                  <PostContentForm
                    postRef={postRef}
                    onEditorMount={editorSeed.current.attach}
                    onEditorInput={handleEditorInput}
                    previewHtml={previewHtml}
                    onRegenerate={isGeneral ? undefined : onRegenerate}
                  />
                  <PlatformPicker
                    accounts={accounts}
                    selectedIds={selectedIds}
                    onToggle={(id) => setSelectedIds((prev) => toggleAccount(prev, id))}
                    isLoading={accountsQuery.isLoading}
                    loadError={accountsQuery.isError}
                    onRetry={() => void accountsQuery.refetch()}
                    configured={accountsQuery.data?.configured ?? true}
                    blockReason={accountsQuery.data ? blockReason : null}
                  />
                  {platforms.includes("facebook") && !isGeneral && (
                    <FacebookOptionsCard
                      viewLink={viewLink}
                      onViewLinkChange={setViewLink}
                      priceBadge={priceBadge}
                      onPriceBadgeChange={setPriceBadge}
                    />
                  )}
                  <PostImagesGrid
                    urlImages={images.urlImages}
                    pendingFileCount={images.pendingFiles.length}
                    imageOrder={imageOrder}
                    loadingUrlImages={images.loadingUrlImages}
                    selectedUrlCount={images.selectedUrlCount}
                    formattingCount={preformat.formatting}
                    onToggleUrl={images.toggleUrlImage}
                    onMove={images.moveImage}
                    onInsert={images.insertImage}
                    onSetAllUrls={images.setAllUrlImages}
                    onFiles={images.handleFiles}
                    onRemove={images.removeImage}
                    onUrlSize={images.setUrlSourceSize}
                    onLocalSize={images.setLocalSourceSize}
                    generalPost={isGeneral}
                    uploadProgress={images.uploadProgress}
                  />
                </div>
              </div>
              <PostEditorFooter
                scheduleOn={scheduleOn}
                onScheduleOnChange={setScheduleOn}
                date={scheduleDate}
                time={scheduleTime}
                onDateChange={setScheduleDate}
                onTimeChange={setScheduleTime}
                timeShortcuts={timeShortcuts}
                timezoneLabel={browserTimezoneLabel(timezoneLabel)}
                isScheduled={isScheduled}
                isPending={isPending}
                isBusy={isBusy}
                scheduleBlocked={!!blockReason}
                formatCount={stillToFormat}
                onSaveDraft={handleSaveDraft}
                onSchedule={handleSaveAndSchedule}
              />
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>You have edits that have not been saved or scheduled.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDiscard(false);
                onOpenChange(false);
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
