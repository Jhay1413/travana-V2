import { useCallback, useEffect, useState } from "react";
import { isDirty, rebaseDraft, setField, toFormState, type ProfileFieldKey, type ProfileFormState } from "../lib/profile-form";
import type { AgencyProfileView } from "../types";

interface FormPair {
  saved: ProfileFormState;
  draft: ProfileFormState;
}

export function useProfileForm(data: AgencyProfileView | undefined) {
  const [form, setForm] = useState<FormPair | null>(null);

  useEffect(() => {
    if (!data) return;
    const next = toFormState(data);
    setForm((prev) => ({ saved: next, draft: prev ? rebaseDraft(prev.saved, prev.draft, next) : next }));
  }, [data]);

  const set = useCallback((key: ProfileFieldKey, value: string) => {
    setForm((prev) => (prev ? { ...prev, draft: setField(prev.draft, key, value) } : prev));
  }, []);

  const reset = useCallback(() => {
    setForm((prev) => (prev ? { saved: prev.saved, draft: prev.saved } : prev));
  }, []);

  /** After a save: `submitted` is the draft that was sent, so typing done meanwhile survives. */
  const applySaved = useCallback((submitted: ProfileFormState, result: AgencyProfileView) => {
    const next = toFormState(result);
    setForm((prev) => ({ saved: next, draft: prev ? rebaseDraft(submitted, prev.draft, next) : next }));
    return next;
  }, []);

  return {
    saved: form?.saved,
    draft: form?.draft,
    dirty: form ? isDirty(form.saved, form.draft) : false,
    set,
    reset,
    applySaved,
  };
}
