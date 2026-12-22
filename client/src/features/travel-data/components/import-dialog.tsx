import { useState, type ChangeEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TRAVEL_CSV_COLUMNS } from "@shared/travel-data/travel-data.contract";
import { useImportTravelCsv } from "../api/use-travel-data";
import { requestErrorMessage } from "../lib/travel-data";
import type { TravelImportResult } from "../types";

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (text: string) => void;
}

const MAX_ERROR_ROWS = 20;

/** Pick a CSV, preview what it would add, then commit. Imports only add new places and hotels. */
export function ImportDialog({ open, onOpenChange, onDone }: ImportDialogProps) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<TravelImportResult | null>(null);
  const [error, setError] = useState("");
  const run = useImportTravelCsv();

  const reset = () => {
    setCsv("");
    setFileName("");
    setPreview(null);
    setError("");
  };

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    setCsv(text);
    setFileName(file.name);
    setPreview(null);
    setError("");
    try {
      setPreview(await run.mutateAsync({ csv: text, commit: false }));
    } catch (err) {
      setError(requestErrorMessage(err, "The file could not be read."));
    }
  };

  const commit = async () => {
    setError("");
    try {
      const result = await run.mutateAsync({ csv, commit: true });
      const a = result.summary.added;
      onDone(`Import done: ${a.country} countries, ${a.destination} destinations, ${a.resort} resorts and ${a.hotel} hotels added.`);
      close(false);
    } catch (err) {
      setError(requestErrorMessage(err, "The import failed."));
    }
  };

  const added = preview ? Object.values(preview.summary.added).reduce((s, n) => s + n, 0) : 0;
  const errorRows = preview ? preview.rows.filter((r) => r.action === "error") : [];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-xl" data-testid="dialog-travel-import">
        <DialogHeader>
          <DialogTitle>Import from CSV</DialogTitle>
          <DialogDescription>
            Columns: {TRAVEL_CSV_COLUMNS.join(", ")}. Only new places and hotels are added; nothing existing is changed or removed. You’ll see a preview first.
          </DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1.5 text-xs font-semibold">
          CSV file
          <input type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e)} data-testid="input-import-file" className="text-sm font-normal" />
        </label>
        {run.isPending ? <p className="text-sm text-[#4B5563]">Working…</p> : null}
        {error ? (
          <p role="alert" className="text-sm font-semibold text-[#B91C1C]" data-testid="text-import-error">
            {error}
          </p>
        ) : null}
        {preview ? (
          <div className="flex flex-col gap-2 text-sm" data-testid="import-preview">
            <p data-testid="text-import-summary">
              {fileName}: {preview.summary.rows} rows. {added} to add ({preview.summary.added.country} countries, {preview.summary.added.destination}{" "}
              destinations, {preview.summary.added.resort} resorts, {preview.summary.added.hotel} hotels), {preview.summary.exists} already there,{" "}
              {preview.summary.errors} with errors.
            </p>
            {errorRows.length > 0 ? (
              <ul className="max-h-40 list-disc overflow-auto pl-5 text-[13px] text-[#B91C1C]" data-testid="list-import-errors">
                {errorRows.slice(0, MAX_ERROR_ROWS).map((r) => (
                  <li key={r.line}>
                    Line {r.line}: {r.message}
                  </li>
                ))}
                {errorRows.length > MAX_ERROR_ROWS ? <li>…and {errorRows.length - MAX_ERROR_ROWS} more</li> : null}
              </ul>
            ) : null}
            <button
              type="button"
              disabled={run.isPending || added === 0 || preview.summary.errors > 0}
              onClick={() => void commit()}
              data-testid="button-import-commit"
              className="h-11 cursor-pointer self-start rounded-xl border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44] disabled:opacity-50"
            >
              Add {added} new {added === 1 ? "item" : "items"}
            </button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
