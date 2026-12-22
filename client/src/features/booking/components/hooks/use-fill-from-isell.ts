import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { Path, PathValue, UseFormReturn } from "react-hook-form";
import { normaliseHaysRef } from "@shared/booking-refs";
import { fillButtonState, previewFailureMessage, useIsellImportAvailability, usePreviewFromIsell, type FillButtonState, type IsellImportPreview } from "@/features/isell-import";
import type { BookingFormValues } from "@/features/booking/types";
import { useToast } from "@/hooks/use-toast";
import type { CommissionMark } from "@/features/booking/lib/isell-commission-mark";
import { changedLabels, clearedLabels, errorFieldFor, ISELL_FILL_KEYS, needsLodgeResetSkip, previewToFormValues, reapplyValues, replacedFields, withResets } from "@/features/booking/lib/isell-fill";

const SET_OPTIONS = { shouldDirty: true } as const;
const ISELL_ERROR_TYPE = "isell";

function setOne<K extends keyof BookingFormValues & Path<BookingFormValues>>(form: UseFormReturn<BookingFormValues>, key: K, value: BookingFormValues[K]): void {
  form.setValue(key, value as PathValue<BookingFormValues, K>, SET_OPTIONS);
}

function setValues(form: UseFormReturn<BookingFormValues>, values: Partial<BookingFormValues>, keys: ReadonlyArray<keyof BookingFormValues>): void {
  for (const key of keys) {
    const value = values[key];
    if (value !== undefined) setOne(form, key, value as BookingFormValues[typeof key]);
  }
}

export interface FillResult {
  preview: IsellImportPreview;
}

/**
 * "Fill from iSell" for the booking form. Press: read the typed HAY (read only), ask once before replacing details the staff
 * already entered, then set the form's values through react-hook-form (the form's own effects keep working), put a "pick this"
 * message on every field Travana could not match, and leave Save to the staff. The commission mark keeps iSell's Profit safe from
 * the form's auto-commission effect. Declare the hook AFTER the form's flight date effect: a second pass in this hook's effect
 * restores iSell's flight dates once that effect has run (same commit, not timing dependent).
 */
export function useFillFromIsell(form: UseFormReturn<BookingFormValues>, haysRef: string, isExisting: boolean, commissionMark: CommissionMark, skipLodgeResetRef: MutableRefObject<boolean>) {
  const { toast } = useToast();
  const availability = useIsellImportAvailability();
  const read = usePreviewFromIsell();
  const [result, setResult] = useState<FillResult | null>(null);
  const [waiting, setWaiting] = useState<{ preview: IsellImportPreview; labels: string[]; cleared: string[] } | null>(null);
  const [tick, setTick] = useState(0);
  const second = useRef<Partial<BookingFormValues>>({});
  const flagged = useRef<Set<keyof BookingFormValues>>(new Set());

  const apply = useCallback(
    (preview: IsellImportPreview) => {
      // iSell's values, and a reset for what iSell owns but has nothing for (no stale operator, hotel or board).
      const fromIsell = previewToFormValues(preview.form);
      const { values } = withResets(fromIsell);
      for (const key of flagged.current) form.clearErrors(key);
      flagged.current = new Set();
      // The form clears the lodge when the park changes: skip that once, the fill sets both together.
      if (needsLodgeResetSkip(form.getValues("parkId"), values)) skipLodgeResetRef.current = true;
      setValues(form, values, ISELL_FILL_KEYS);
      // iSell's Profit stays as given until the staff change commission, operator, price or holiday type by hand.
      if (fromIsell.commission !== undefined) commissionMark.set();
      for (const u of preview.unresolved) {
        const key = errorFieldFor(u.field);
        if (!key) continue;
        form.setError(key, { type: ISELL_ERROR_TYPE, message: u.message });
        flagged.current.add(key);
      }
      second.current = reapplyValues(values);
      setResult({ preview });
      setTick((t) => t + 1);
    },
    [form, commissionMark, skipLodgeResetRef],
  );

  // A pick message goes away as soon as the staff give the field a value.
  useEffect(() => {
    const sub = form.watch((values, { name, type }) => {
      commissionMark.onFieldChange(name, type);
      const key = name as keyof BookingFormValues | undefined;
      if (key && flagged.current.has(key) && values[key]) {
        flagged.current.delete(key);
        form.clearErrors(key);
      }
    });
    return () => sub.unsubscribe();
  }, [form, commissionMark]);

  // After the form's own flight-date effect (flight dates from the check-in date) has run, in the same commit.
  useEffect(() => {
    if (tick === 0) return;
    setValues(form, second.current, Object.keys(second.current) as Array<keyof BookingFormValues>);
  }, [tick, form]);

  const fill = useCallback(async () => {
    const hay = normaliseHaysRef(haysRef);
    if (!hay) return;
    try {
      const preview = await read.mutateAsync(hay);
      // Typed something else while iSell was being read: the answer is for another HAY, so it is dropped.
      if (normaliseHaysRef(form.getValues("haysRef") ?? "") !== hay) return;
      const { values, resetKeys } = withResets(previewToFormValues(preview.form));
      const changed = replacedFields(form.getValues(), values, { isExisting });
      if (changed.length > 0) setWaiting({ preview, labels: changedLabels(changed), cleared: clearedLabels(form.getValues(), resetKeys, isExisting) });
      else apply(preview);
    } catch (err) {
      toast({ title: "Could not read iSell", description: previewFailureMessage(err), variant: "destructive" });
    }
  }, [apply, form, haysRef, isExisting, read, toast]);

  const state: FillButtonState = fillButtonState(availability.data, haysRef ?? "", read.isPending);

  return {
    state,
    /** Hotels, resorts and room types proposed by the last fill: shown by the pickers, added to the catalogue when the booking is saved. */
    pendingCatalogue: result?.preview.pendingCatalogue ?? [],
    busy: read.isPending,
    fill,
    result,
    dismissResult: () => setResult(null),
    confirm: waiting
      ? {
          labels: waiting.labels,
          cleared: waiting.cleared,
          replace: () => {
            apply(waiting.preview);
            setWaiting(null);
          },
          keep: () => setWaiting(null),
        }
      : null,
  };
}
