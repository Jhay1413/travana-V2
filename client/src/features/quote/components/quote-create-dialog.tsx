import { createdQuoteId } from "@/features/quote/lib/created-quote-id";
import { sourceQuoteField } from "@/features/quote/lib/source-quote";
import { useMemo, useState } from "react";
import { FormOverlay } from "@/components/shared/form-shell";
import { useToast } from "@/hooks/use-toast";
import { useCreateQuote, useCreateTransaction, useCreateSocialQuote, useDuplicateQuote } from "@/hooks/mutations";
import { usePackageTypes } from "@/hooks/queries";
import { uploadImagesDirect } from "@/features/quote/api/upload-images-direct";
import { orderedImageUrls, type FormImageItem } from "@/features/quote/lib/form-images";
import { QuoteRHFForm } from "./quote-rhf-form";
import { buildQuotePayload } from "@/features/quote/lib/quote-create-payload";
import type { QuoteFormValues, QuoteCreateDialogProps } from "@/features/quote/types";
import { defaultQuoteFormValues } from "@/features/quote/types";
import type { CreateQuoteData, CreateTransactionData } from "@/features/quote/types";

export { buildQuotePayload };

export function QuoteCreateDialog({
  transactionId,
  clientId,
  userId,
  open,
  onOpenChange,
  onSuccess,
  initialValues,
  initialImages,
  socialPost = false,
  markAsCopy = false,
  duplicateFromQuoteId,
  sourceQuoteId,
  note,
}: QuoteCreateDialogProps) {
  const { toast } = useToast();
  const createQuote = useCreateQuote();
  const createTransaction = useCreateTransaction();
  const createSocialQuote = useCreateSocialQuote();
  const duplicateQuote = useDuplicateQuote();
  const { data: packageTypesData } = usePackageTypes();
  const [isUploadingImages, setIsUploadingImages] = useState(false);

  const defaultValues = useMemo<Partial<QuoteFormValues>>(
    () => ({ ...defaultQuoteFormValues, ...initialValues }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialValues],
  );

  const isSubmitting =
    isUploadingImages ||
    createQuote.isPending ||
    createTransaction.isPending ||
    createSocialQuote.isPending ||
    duplicateQuote.isPending;

  const warnFailedUploads = (failed: number) => {
    if (failed > 0) {
      toast({
        title: "Some images failed to upload",
        description: `${failed} image(s) failed to upload. The rest of your changes were saved.`,
        variant: "destructive",
      });
    }
  };

  const handleSubmit = async (
    values: QuoteFormValues,
    images?: { files: File[]; urls: string[]; items?: FormImageItem[] },
  ) => {
    const quotePayload = buildQuotePayload(values, packageTypesData);
    const imageFiles = images?.files || [];

    // Upload any picked files straight to S3 (presigned PUT) before building the
    // request payload, so the whole submission — quote fields + image URLs —
    // goes to the server as a single plain-JSON request instead of multipart.
    let urlByFile = new Map<File, string>();
    let failedUploads = 0;
    if (imageFiles.length > 0) {
      setIsUploadingImages(true);
      try {
        const result = await uploadImagesDirect(imageFiles);
        urlByFile = result.urlByFile;
        failedUploads = result.failed;
      } finally {
        setIsUploadingImages(false);
      }
    }
    // Slot the uploads back into the order the user arranged in the form; the
    // server assigns `position` from this array's index (and marks the first
    // one primary), so this order is what the gallery ends up showing.
    const imageUrls = images?.items
      ? orderedImageUrls(images.items, urlByFile)
      : [...(images?.urls || []), ...Array.from(urlByFile.values())];

    if (socialPost) {
      const json = {
        ...quotePayload,
        ...(imageUrls.length > 0 && { images: imageUrls }),
      };

      createSocialQuote.mutate(json, {
        onSuccess: (newQuote) => {
          toast({ title: "Social post created", description: "New social post has been created." });
          warnFailedUploads(failedUploads);
          onOpenChange(false);
          onSuccess?.(newQuote.id);
        },
        onError: (err) => {
          toast({
            title: "Failed to create social post",
            description: err instanceof Error ? err.message : "Something went wrong.",
            variant: "destructive",
          });
        },
      });
      return;
    }

    // When converting from enquiry, transactionId is required (unless a clientId is present to create a new transaction)
    if (initialValues && Object.keys(initialValues).length > 0 && !transactionId && !clientId) {
      toast({
        title: "Conversion Error",
        description: "Unable to convert enquiry - transaction ID is missing. Please try again.",
        variant: "destructive",
      });
      return;
    }

    if (transactionId) {
      const json: CreateQuoteData = {
        ...quotePayload,
        transaction_id: transactionId,
        ...sourceQuoteField(sourceQuoteId),
        ...(imageUrls.length > 0 && { images: imageUrls }),
        ...(markAsCopy && initialValues && Object.keys(initialValues).length > 0 && { isQuoteCopy: true }),
      } as CreateQuoteData;

      // Copying an existing quote goes through the duplicate endpoint: it clones
      // the source's extras (each with its own cost/commission), tags and child
      // ages server-side, then applies these form values on top. Plain create
      // would silently drop all of that, because the form never loads extras.
      if (duplicateFromQuoteId) {
        // Always send `images`, even empty: the form was seeded with the
        // source's gallery, so this list is the user's final choice. An absent
        // field tells the server "no opinion" and it clones the source's
        // images — which would undo removing every image in the form.
        duplicateQuote.mutate(
          { id: duplicateFromQuoteId, data: { ...json, images: imageUrls } },
          {
            onSuccess: (newQuote) => {
              toast({ title: "Quote copied", description: "The copy has been created." });
              warnFailedUploads(failedUploads);
              onOpenChange(false);
              onSuccess?.(newQuote.id);
            },
            onError: (err) => {
              toast({
                title: "Failed to copy quote",
                description: err instanceof Error ? err.message : "Something went wrong.",
                variant: "destructive",
              });
            },
          },
        );
        return;
      }

      createQuote.mutate(json, {
        onSuccess: (newQuote) => {
          toast({ title: "Quote created", description: "New quote has been created." });
          warnFailedUploads(failedUploads);
          onOpenChange(false);
          onSuccess?.(newQuote.id);
        },
        onError: (err) => {
          toast({
            title: "Failed to create quote",
            description: err instanceof Error ? err.message : "Something went wrong.",
            variant: "destructive",
          });
        },
      });
    } else if (clientId && userId) {
      const txnJson = {
        client_id: clientId,
        user_id: userId,
        lead_source: values.leadSource || undefined,
        is_test: values.is_test === true,
        quote: {
          ...quotePayload,
          quote_status: values.status || "QUOTE_IN_PROGRESS",
          ...sourceQuoteField(sourceQuoteId),
          ...(imageUrls.length > 0 && { images: imageUrls }),
          ...(markAsCopy && initialValues && Object.keys(initialValues).length > 0 && { isQuoteCopy: true }),
        },
      };

      createTransaction.mutate(txnJson as CreateTransactionData, {
          onSuccess: (txn) => {
            toast({ title: "Quote created", description: "New quote has been created." });
            warnFailedUploads(failedUploads);
            onOpenChange(false);
            const newQuoteId = createdQuoteId(txn);
            if (newQuoteId) {
              onSuccess?.(newQuoteId);
            }
          },
          onError: (err) => {
            toast({
              title: "Failed to create quote",
              description: err instanceof Error ? err.message : "Something went wrong.",
              variant: "destructive",
            });
          },
        }
      );
    }
  };

  const [formDirty, setFormDirty] = useState(false);
  if (!open) return null;

  return (
    <FormOverlay label={socialPost ? "Create social post" : "Add quote"} onClose={() => onOpenChange(false)} preventClose={isSubmitting} isDirty={formDirty} variant="popup" data-testid="quote-create-drawer">
      <QuoteRHFForm
        key={(transactionId || clientId || "social") + open}
        title={socialPost ? "Add social post" : "Add quote"}
        subtitle={socialPost ? "No client will be attached" : undefined}
        defaultValues={defaultValues}
        onSubmit={handleSubmit}
        isLoading={isSubmitting}
        submitLabel={socialPost ? "Create Social Post" : "Create Quote"}
        onCancel={() => onOpenChange(false)}
        onDirtyChange={setFormDirty}
        initialImageUrls={initialImages}
        socialPost={socialPost}
        note={note}
      />
    </FormOverlay>
  );
}
