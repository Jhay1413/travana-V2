import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/features/social";
import { cn } from "@/lib/utils";
import { useImportCommunityPosts } from "../api/use-community-queries";
import {
  chunkDeals,
  combineImportFiles,
  failedBatchResult,
  IMPORT_OUTCOME_LABEL,
  importRowTitle,
  importTotalsText,
  mergeImportResults,
  offsetImportResult,
  sortImportRows,
} from "../lib/import-json";
import type { CommunityImportResult } from "../types";

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";
const OUTLINE_BUTTON = cn("cursor-pointer border border-[#CBD5E1] bg-white font-semibold text-[#111827] disabled:cursor-default disabled:opacity-50", FOCUS);

interface ImportRun {
  total: number;
  done: number;
  running: boolean;
  stopped: boolean;
  parts: CommunityImportResult[];
}

/** Super Admin: pick one or more JSON files, import their deals in small batches with live progress, then show what happened to each. */
export function CommunityImportJson() {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef(false);
  const importDeals = useImportCommunityPosts();
  const [run, setRun] = useState<ImportRun | null>(null);

  const runImport = async (deals: unknown[]) => {
    const batches = chunkDeals(deals);
    stopRef.current = false;
    const parts: CommunityImportResult[] = [];
    setRun({ total: deals.length, done: 0, running: true, stopped: false, parts });
    let offset = 0;
    let stopped = false;
    for (const batch of batches) {
      if (stopRef.current) {
        stopped = true;
        break;
      }
      try {
        parts.push(offsetImportResult(await importDeals.mutateAsync(batch), offset));
      } catch (err) {
        parts.push(failedBatchResult(offset, batch.length, errorMessage(err, "This batch could not be imported.")));
      }
      offset += batch.length;
      setRun({ total: deals.length, done: offset, running: true, stopped: false, parts: [...parts] });
    }
    setRun({ total: deals.length, done: offset, running: false, stopped, parts: [...parts] });
  };

  const onPick = async (fileList: FileList | null) => {
    const files = fileList ? Array.from(fileList) : [];
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;
    const texts = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
    const combined = combineImportFiles(texts);
    if (!combined.ok) {
      toast({ title: "Could not import", description: combined.error, variant: "destructive" });
      return;
    }
    await runImport(combined.deals);
  };

  const merged = run ? mergeImportResults(run.parts) : null;
  // While running the rows fill in file order; once finished the failed ones move to the top.
  const rows = merged ? (run?.running ? merged.results : sortImportRows(merged.results)) : [];
  const percent = run && run.total > 0 ? Math.round((run.done / run.total) * 100) : 0;
  const totals = merged ? importTotalsText(merged.totals) : "";
  const progressText = !run
    ? ""
    : run.running
      ? `${run.done} of ${run.total} done`
      : run.stopped
        ? `Stopped — ${run.done} of ${run.total} imported`
        : `${run.done} of ${run.total} done`;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void onPick(e.target.files)}
        data-testid="input-admin-community-import-file"
      />
      <button
        type="button"
        disabled={run?.running === true}
        onClick={() => inputRef.current?.click()}
        className={cn(OUTLINE_BUTTON, "min-h-9 rounded-[10px] px-3 text-[13px]")}
        data-testid="button-admin-community-import"
      >
        {run?.running ? `Importing ${run.done}/${run.total}…` : "Import JSON"}
      </button>

      <Dialog open={run !== null} onOpenChange={(open) => !open && !run?.running && setRun(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto text-[#111827]" data-testid="dialog-admin-community-import-result">
          <DialogHeader>
            <DialogTitle>{run?.running ? "Importing deals…" : "Import finished"}</DialogTitle>
            <DialogDescription data-testid="text-admin-community-import-totals">{totals}</DialogDescription>
          </DialogHeader>
          <div>
            <p className="m-0 mb-1.5 text-[13px] font-semibold" data-testid="text-admin-community-import-progress">{progressText}</p>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#CBD5E1]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <div className="h-full bg-[#111827] transition-all" style={{ width: `${percent}%` }} />
            </div>
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {rows.map((row) => (
              <li key={row.index} className="border-t border-[#EEF1F5] py-2.5 text-[13px]" data-testid={`row-admin-community-import-${row.index}`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate font-semibold">{importRowTitle(row)}</span>
                  <span className={cn("shrink-0 text-xs font-semibold", row.outcome === "failed" ? "text-[#B91C1C]" : "text-[#4B5563]")}>{IMPORT_OUTCOME_LABEL[row.outcome]}</span>
                </div>
                {row.error && <p className="m-0 mt-0.5 text-xs text-[#B91C1C]">{row.error}</p>}
                {row.warnings.map((w) => (
                  <p key={w} className="m-0 mt-0.5 text-xs text-[#4B5563]">{w}</p>
                ))}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            {run?.running && (
              <button
                type="button"
                onClick={() => {
                  stopRef.current = true;
                }}
                className={cn(OUTLINE_BUTTON, "min-h-9 rounded-[10px] px-3 text-[13px]")}
                data-testid="button-admin-community-import-stop"
              >
                Stop
              </button>
            )}
            <button type="button" disabled={run?.running === true} onClick={() => setRun(null)} className={cn(OUTLINE_BUTTON, "min-h-9 rounded-[10px] px-3 text-[13px]")} data-testid="button-admin-community-import-close">
              Close
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
