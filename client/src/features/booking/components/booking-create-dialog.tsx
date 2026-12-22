import { useMemo, useState } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { FormOverlay } from "@/components/shared/form-shell";
import { useToast } from "@/hooks/use-toast";
import { useCreateTransaction } from "@/hooks/mutations";
import {
  useAddBookingImageUrls,
  useReorderBookingImages,
  useUploadBookingImages,
} from "@/features/booking/api/use-booking-image-mutations";
import { orderedImageUrls, type FormImageItem } from "@/features/quote/lib/form-images";
import { usePackageTypes, useCurrentUser } from "@/hooks/queries";
import { useReconcileUpsells } from "@/features/booking/api/use-booking-upsell-mutations";
import { saveUpsellsAfterCreate } from "@/features/booking/lib/save-upsells-after-create";
import { useQueueIsellCheckAfterSave, useRememberOperatorAfterSave } from "@/features/isell-import";
import { BookingRHFForm } from "./booking-rhf-form";
import { buildBookingCreatePayload } from "@/features/booking/lib/booking-create-payload";
import type { BookingFormValues, BookingCreateDialogProps, BookingSaveExtra } from "@/features/booking/types";
import { defaultBookingFormValues } from "@/features/booking/types";
import type { CreateTransactionData } from "@/features/quote/types";

export function BookingCreateDialog({
  clientId,
  open,
  onOpenChange,
  onSuccess,
  initialValues,
}: BookingCreateDialogProps) {
  const { toast } = useToast();
  const createTransaction = useCreateTransaction();
  const uploadImages = useUploadBookingImages();
  const addImageUrls = useAddBookingImageUrls();
  const reorderImages = useReorderBookingImages();
  const { reconcile: reconcileUpsells } = useReconcileUpsells();
  // The create call resolves before upsells/images are saved; keep the form locked until all of it is done.
  const [isFinalizing, setIsFinalizing] = useState(false);
  const { data: packageTypesData } = usePackageTypes();
  const { data: currentUser } = useCurrentUser();
  const queueIsellCheck = useQueueIsellCheckAfterSave();
  const rememberOperator = useRememberOperatorAfterSave();

  const defaultValues = useMemo<Partial<BookingFormValues>>(
    () => ({ ...defaultBookingFormValues, ...initialValues }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialValues],
  );

  const handleSubmit = async (
    values: BookingFormValues,
    images?: { files: File[]; urls: string[]; deletedImageIds: string[]; items?: FormImageItem[] },
    extra?: BookingSaveExtra,
  ) => {
    if (!currentUser?.id) {
      toast({
        title: "Error",
        description: "Unable to determine current user.",
        variant: "destructive",
      });
      return;
    }

    const payload = buildBookingCreatePayload(values, clientId, currentUser.id, packageTypesData, extra?.pendingCatalogue);
    setIsFinalizing(true);
    createTransaction.mutate(payload, {
      onSuccess: async (result) => {
       try {
        const bookingId = result?.booking?.id;

        // Images are attached after the booking exists, since they need its id.
        // Previously this handler ignored the `images` argument entirely, so
        // anything picked while creating a booking was silently discarded.
        const imageFiles = images?.files ?? [];
        const importedUrls = images?.items
          ? images.items.flatMap((i) => (i.kind === "url" ? [i.url] : []))
          : images?.urls ?? [];
        let imagesFailed = false;
        // The booking create endpoint ignores upsells; they are saved through
        // their own endpoints once the booking id exists (same as edit).
        const upsellResult = await saveUpsellsAfterCreate(reconcileUpsells, bookingId, values.upsells);

        if (bookingId && (imageFiles.length > 0 || importedUrls.length > 0)) {
          const urlByFile = new Map<File, string>();
          if (imageFiles.length > 0) {
            try {
              // Returns the inserted rows in the order the files were sent, so a
              // File can be paired back to its stored URL for the reorder below.
              const uploaded = await uploadImages.mutateAsync({ bookingId, files: imageFiles });
              if (Array.isArray(uploaded)) {
                imageFiles.forEach((file, i) => {
                  const url = uploaded[i]?.url;
                  if (typeof url === "string" && url) urlByFile.set(file, url);
                });
              }
            } catch {
              imagesFailed = true;
            }
          }
          if (importedUrls.length > 0) {
            try {
              await addImageUrls.mutateAsync({ bookingId, urls: importedUrls });
            } catch {
              imagesFailed = true;
            }
          }
          // Apply the arrangement from the form once every image exists.
          const orderedUrls = images?.items ? orderedImageUrls(images.items, urlByFile) : [];
          if (orderedUrls.length > 1) {
            try {
              await reorderImages.mutateAsync({ bookingId, imageUrls: orderedUrls });
            } catch {
              imagesFailed = true;
            }
          }
        }

        const problems = [
          !upsellResult.ok
            ? `some upsells may not have saved (${requestErrorMessage(upsellResult.error, "please check")}) - check the booking before adding any again`
            : null,
          imagesFailed ? "some images failed to save" : null,
        ].filter(Boolean);
        toast({
          title: "Booking created",
          description:
            problems.length > 0
              ? `Booking was created, but ${problems.join(" and ")}.`
              : "New booking has been created.",
          variant: problems.length > 0 ? "destructive" : "default",
        });
        // A booking with a HAY: ask for the iSell check so the receipts become payments (never fails the save).
        void queueIsellCheck(bookingId, values.haysRef);
        rememberOperator(extra?.isellPreview, values.tourOperatorId, values.extraAccommodations);
        onOpenChange(false);
        onSuccess?.(bookingId || "");
       } finally {
        setIsFinalizing(false);
       }
      },
      onError: (err) => {
        setIsFinalizing(false);
        toast({
          title: "Failed to create booking",
          description: err instanceof Error ? err.message : "Something went wrong.",
          variant: "destructive",
        });
      },
    });
  };

  const [formDirty, setFormDirty] = useState(false);
  if (!open) return null;

  const busy = createTransaction.isPending || isFinalizing;

  return (
    <FormOverlay label="Create booking" onClose={() => onOpenChange(false)} preventClose={busy} isDirty={formDirty} variant="popup" data-testid="booking-create-drawer">
      <BookingRHFForm
        key={clientId + open}
        title="Add booking"
        defaultValues={defaultValues}
        onSubmit={handleSubmit}
        isLoading={busy}
        submitLabel="Create Booking"
        onCancel={() => onOpenChange(false)}
        onDirtyChange={setFormDirty}
        clientId={clientId}
      />
    </FormOverlay>
  );
}
