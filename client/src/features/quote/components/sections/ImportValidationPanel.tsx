import { AlertCircle, Info, X } from "lucide-react";
import type { ImportValidation } from "@/features/quote/api/use-page-capture-import";
import { aiFilledLabels, getImportErrors } from "@/features/quote/lib/import-validation";

interface ImportValidationPanelProps {
  validation: ImportValidation | null;
  /** Quote field names the server's AI fallback filled. */
  aiFilled?: readonly string[];
  onDismiss: () => void;
}

// Surfaces real errors the scrape/import API found with the deal it just
// returned (e.g. a money field left blank on purpose), and which fields the AI
// fallback read from the page. Never blocks anything — the quote already landed
// in the form. Warnings are intentionally not shown: the panel appears only
// when there is at least one error or at least one AI-read field.
export function ImportValidationPanel({ validation, aiFilled = [], onDismiss }: ImportValidationPanelProps) {
  const errors = getImportErrors(validation);
  const aiLabels = aiFilledLabels(aiFilled);
  if (errors.length === 0 && aiLabels.length === 0) return null;

  return (
    <div className="space-y-2 rounded-xl border border-[#E3E8EF] bg-white p-3" data-testid="import-validation-panel">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold text-[#1F2937]">
          {errors.length > 0 ? "Check this import before saving" : "Import notes"}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss import errors"
          className="text-black/40 transition hover:text-black/70"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {errors.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <ul className="space-y-1.5 text-[13px] text-[#1F2937]">
            {errors.map((issue, i) => (
              <li key={i}>
                {issue.fieldLabel && <span className="font-medium text-red-700">{issue.fieldLabel}: </span>}
                {issue.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {aiLabels.length > 0 && (
        <div
          className="flex gap-2 rounded-lg border border-[#E3E8EF] bg-[#F8FAFC] p-2.5"
          data-testid="import-ai-filled"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]" />
          <div className="text-[13px] text-[#1F2937]">
            <p className="font-medium">Read by AI from the page — check before saving:</p>
            <p className="mt-0.5 text-[#475569]">{aiLabels.join(", ")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
