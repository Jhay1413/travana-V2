import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FormButton, FormOverlay } from "@/components/shared/form-shell";
import { CatalogueAddProvider } from "@/components/ui/catalogue-add-context";
import { Spinner } from "@/components/ui/spinner";
import { usePackageTypes } from "@/hooks/queries";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import {
  QuoteFormSourcesProvider,
  QuoteRHFForm,
  DEAL_FINDER_MAX_IMAGES,
  imageLimitNote,
  orderedImageUrls,
  overImageLimit,
  uploadImagesDirect,
  type CommunityCardValue,
  type FormImageItem,
  type QuoteFormValues,
} from "@/features/quote";
import { useCreateDealFinderPost, useDealFinderPost, useUpdateDealFinderPost, DEAL_FINDER_FORM_SOURCES } from "../api/use-deal-finder-queries";
import { editedToast } from "../lib/deal-finder-card";
import { resolveDealNames } from "../lib/resolve-deal-names";
import { dealLinkDropped, sanitiseDealFinderValues, toCommunityCardValue, toDealFinderPostBody } from "../lib/to-community-deal";

export interface CommunityDealDialogProps {
  /** The deal being edited; null adds a new one. */
  editId: string | null;
  onClose: () => void;
}

interface FormImages {
  files: File[];
  urls: string[];
  items?: FormImageItem[];
}

/**
 * "Add deal" / "Edit deal": the same quote form as a new social quote, with its lookups and import served
 * by the /deal-finder endpoints (a deal finder has no agency). Saving stores a Community post.
 */
export function CommunityDealDialog({ editId, onClose }: CommunityDealDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isEdit = editId !== null;
  const existing = useDealFinderPost(editId);
  const { data: packageTypes } = usePackageTypes();
  const { useTourOperators, useAirports } = DEAL_FINDER_FORM_SOURCES;
  const { data: operators } = useTourOperators();
  const { data: airports } = useAirports();
  const createPost = useCreateDealFinderPost();
  const updatePost = useUpdateDealFinderPost();
  const [uploading, setUploading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const busy = uploading || createPost.isPending || updatePost.isPending;
  // The "Community card" section (hook, caption, who it's for): null until the user changes it, else what they typed.
  const [cardEdit, setCardEdit] = useState<CommunityCardValue | null>(null);
  const savedCard = useMemo(() => toCommunityCardValue(existing.data), [existing.data]);
  const card = cardEdit ?? savedCard;
  const cardDirty = cardEdit !== null && (cardEdit.hook !== savedCard.hook || cardEdit.caption !== savedCard.caption || cardEdit.whoFor !== savedCard.whoFor);

  const defaultValues = useMemo<Partial<QuoteFormValues> | undefined>(
    () => (existing.data?.formValues ?? undefined) as Partial<QuoteFormValues> | undefined,
    [existing.data],
  );
  // Saved photos open as saved photos (their URL doubles as the id), so they keep their place and survive an Import.
  const existingImages = useMemo(() => existing.data?.images.map((image) => ({ id: image.url, url: image.url })), [existing.data]);
  const submittingRef = useRef(false);

  const fail = (title: string, message: string) => {
    setFormError(message);
    toast({ title, description: message, variant: "destructive" });
  };

  const handleSubmit = async (rawValues: QuoteFormValues, images?: FormImages) => {
    if (busy || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitDeal(rawValues, images);
    } finally {
      submittingRef.current = false;
    }
  };

  const submitDeal = async (rawValues: QuoteFormValues, images?: FormImages) => {
    setFormError(null);
    // Hidden fields (discount, commission, extras outside the package) must not affect the saved deal.
    const values = sanitiseDealFinderValues(rawValues);

    // Refuse before uploading anything when there are more photos than the server takes.
    const photoCount = images?.items ? images.items.length : (images?.files.length ?? 0) + (images?.urls.length ?? 0);
    if (overImageLimit(photoCount, DEAL_FINDER_MAX_IMAGES)) {
      fail("Too many photos", `${imageLimitNote(DEAL_FINDER_MAX_IMAGES)} Remove some photos, then save again.`);
      return;
    }

    let urlByFile = new Map<File, string>();
    let failedUploads = 0;
    const files = images?.files ?? [];
    if (files.length > 0) {
      setUploading(true);
      try {
        const result = await uploadImagesDirect(files, DEAL_FINDER_FORM_SOURCES.presignUrl, { includeSize: true });
        urlByFile = result.urlByFile;
        failedUploads = result.failed;
      } finally {
        setUploading(false);
      }
    }
    const imageUrls = images?.items
      ? orderedImageUrls(images.items, urlByFile)
      : [...(images?.urls ?? []), ...Array.from(urlByFile.values())];

    // The holiday type name decides the card's type tile (cruise / lodge), so never save before the list has loaded.
    if (!packageTypes) {
      fail("Can't save yet", "The holiday types are still loading. Try again in a moment.");
      return;
    }
    const packageTypeName = packageTypes.find((p: { id: string; name: string }) => p.id === values.packageType)?.name ?? null;
    const names = await resolveDealNames(values, { queryClient, operators, airports });
    const body = toDealFinderPostBody(values, names, packageTypeName, imageUrls, card);
    if (!body.deal.title) {
      fail("Can't save yet", "Add a deal title, or pick a hotel or destination, so the card has a name.");
      return;
    }
    if (dealLinkDropped(values.quoteLink)) {
      toast({ title: "Deal link not saved", description: "The card only carries https links, so the quote link was left off." });
    }

    try {
      if (editId) {
        const result = await updatePost.mutateAsync({ id: editId, body });
        toast(editedToast(result.contentChanged));
      } else {
        await createPost.mutateAsync(body);
        toast({ title: "Deal added", description: "It is now on the board for every agency." });
      }
      if (failedUploads > 0) {
        toast({ title: "Some images failed to upload", description: `${failedUploads} image(s) failed to upload. The rest was saved.`, variant: "destructive" });
      }
      onClose();
    } catch (err) {
      // The server's validation message (for example "Price must be 99,999,999 or less") stays on screen.
      fail(isEdit ? "Could not save the deal" : "Could not add the deal", requestErrorMessage(err, "Something went wrong. Try again."));
    }
  };

  const label = isEdit ? "Edit deal" : "Add deal";
  const waitingForDeal = isEdit && !existing.data;

  return (
    <FormOverlay label={label} onClose={onClose} preventClose={busy} isDirty={dirty || cardDirty} variant="popup" data-testid="community-deal-dialog">
      {waitingForDeal ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-sm" data-testid="community-deal-loading">
          {existing.isError ? (
            <>
              <p className="font-medium text-red-600">{requestErrorMessage(existing.error, "This deal could not be loaded.")}</p>
              <FormButton onClick={onClose}>Close</FormButton>
            </>
          ) : (
            <Spinner className="h-6 w-6" />
          )}
        </div>
      ) : (
        <QuoteFormSourcesProvider sources={DEAL_FINDER_FORM_SOURCES}>
          <CatalogueAddProvider allowed={false}>
            {formError && (
              <div role="alert" className="border-b border-[#FECACA] bg-[#FEF2F2] px-7 py-2.5 text-[13px] font-medium text-[#B91C1C]" data-testid="community-deal-error">
                {formError}
              </div>
            )}
            <QuoteRHFForm
              key={editId ?? "new"}
              variant="deal-finder"
              title={label}
              subtitle="Shared with every agency on Travana"
              defaultValues={defaultValues}
              onSubmit={handleSubmit}
              isLoading={busy}
              submitLabel={isEdit ? "Save changes" : "Add deal"}
              onCancel={onClose}
              onDirtyChange={setDirty}
              existingImages={existingImages}
              communityCard={{ value: card, onChange: setCardEdit }}
            />
          </CatalogueAddProvider>
        </QuoteFormSourcesProvider>
      )}
    </FormOverlay>
  );
}
