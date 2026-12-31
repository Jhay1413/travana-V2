import { useState } from "react";
import { cn } from "@/lib/utils";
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
import type { GridRow } from "../types";
import { bookingsInfo, breakEvenCheckText, breakEvenTotal, canUndoOverride, checkText, editorHead, hasBreakEven, hasHandSetMonths, hasOverrideTools, isBreakEvenOnlyChange, MAX_NOTE, ownFigureText, previewKeptLine, previewLine, shopPreview, shopTargetChips, total, TYPE_BADGE, type EditorState } from "../lib/editor";
import { MONTH_SHORT } from "../lib/grid-format";
import { parseWhole } from "../lib/parse";
import type { SplitMode } from "../lib/splits";
import { CARD, FOCUS, GROUP, SegButton } from "./seg-button";
import { PendingPill } from "./shared/pending-pill";

const SPLITS: ReadonlyArray<{ value: SplitMode; label: string }> = [
  { value: "seasonal", label: "By season" },
  { value: "even", label: "Evenly" },
  { value: "last", label: "Last year +10%" },
];

const WHO_GROUPS: ReadonlyArray<{ kind: GridRow["kind"]; label: string }> = [
  { kind: "shop", label: "Shops" },
  { kind: "agent", label: "Shop agents" },
  { kind: "homeworker", label: "Homeworkers" },
];

const INPUT = cn("box-border h-11 rounded-xl border border-[#CBD5E1] px-3 text-[16px]", FOCUS);

interface EditorProps {
  editor: EditorState;
  row: GridRow;
  rows: readonly GridRow[];
  onWho: (key: string) => void;
  onAnnual: (n: number) => void;
  onStretch: (n: number) => void;
  onBonus: (which: "bonus1" | "bonus2", value: string) => void;
  onNote: (value: string) => void;
  onSplit: (mode: SplitMode) => void;
  onMonth: (index: number, n: number) => void;
  onBreakEvenAnnual: (n: number) => void;
  onBreakEvenMonth: (index: number, n: number) => void;
  onSave: () => void;
  onReset: () => void;
  onUndo: () => void;
  undoing: boolean;
  onAuto: () => void;
  autoing: boolean;
  saving: boolean;
  savedMessage: string;
  saveError: string;
}

export function TargetEditor(p: EditorProps) {
  const { editor, row, rows } = p;
  const sum = total(editor);
  const badge = TYPE_BADGE[row.kind];
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [confirmAuto, setConfirmAuto] = useState(false);
  const preview = shopPreview(editor, row, rows);
  const handSet = hasHandSetMonths(row);
  const overrideTools = hasOverrideTools(row, editor.metric);
  const ownFigure = ownFigureText(row, editor.metric);
  const canUndo = canUndoOverride(row, editor.metric);
  return (
    <section id="set" aria-labelledby="setH" className={cn(CARD, "flex min-w-0 flex-[1.5_1_620px] scroll-mt-4 flex-col gap-[18px]")} data-testid="targets-editor">
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h2 id="setH" className="m-0 text-[18px] font-semibold">
            Set a target
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[#4B5563]">
            <span data-testid="targets-editor-head">{editorHead(row, editor)}</span>
            {row.pending && <PendingPill testId="targets-editor-pending" />}
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          {handSet && (
            <span className="rounded-full bg-[#FEF3C7] px-3 py-1.5 text-[12px] font-semibold text-[#92400E]" data-testid="targets-handset-marker">
              Set by hand
            </span>
          )}
          <span
            className="rounded-full px-3 py-1.5 text-[12px] font-semibold"
            style={{ background: badge.bg, color: badge.fg }}
            data-testid="targets-editor-type-badge"
          >
            {badge.label}
          </span>
        </span>
      </div>

      <div>
        <div className="mb-2 text-[13px] font-semibold">Who</div>
        {WHO_GROUPS.map((g) => (
          <div key={g.kind} className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="w-[104px] text-[12px] text-[#4B5563]">{g.label}</span>
            {rows
              .filter((r) => r.kind === g.kind)
              .map((r) => {
                const on = r.key === editor.key;
                return (
                  <button
                    key={r.key}
                    type="button"
                    aria-pressed={on}
                    title={r.kind === "agent" ? `${r.name}, ${r.branchName}` : undefined}
                    onClick={() => p.onWho(r.key)}
                    className={cn(
                      "min-h-[40px] cursor-pointer rounded-full border px-[14px] text-[13px] font-semibold",
                      FOCUS,
                      on ? "border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[#CBD5E1] bg-white text-[#1F2937]",
                    )}
                    data-testid={`targets-who-${r.key}`}
                  >
                    {r.name}
                  </button>
                );
              })}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-[18px]">
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Year target {editor.year}
          <input
            type="text"
            inputMode="numeric"
            value={sum ? String(sum) : ""}
            onChange={(e) => p.onAnnual(parseWhole(e.target.value))}
            className={cn(INPUT, "w-[170px] font-semibold")}
            data-testid="targets-annual"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Stretch target, % above
          <input
            type="text"
            inputMode="numeric"
            value={String(editor.stretch)}
            onChange={(e) => p.onStretch(parseWhole(e.target.value))}
            className={cn(INPUT, "w-[120px] font-normal")}
            data-testid="targets-stretch"
          />
        </label>
      </div>

      <p className="m-0 -mt-2 text-[13px] text-[#4B5563]" data-testid="targets-bookings-info">
        {bookingsInfo(editor, row)}
      </p>

      {row.kind === "shop" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-3 text-[13px]" data-testid="targets-shop-targets">
          <b className="font-semibold">This shop's targets for {editor.year}:</b>
          {shopTargetChips(row).map((c) => (
            <span
              key={c.metric}
              className={cn("rounded-full px-3 py-1.5 text-[12px] font-semibold", c.set ? "bg-[#D1FAE5] text-[#047857]" : "bg-[#FEE2E2] text-[#B91C1C]")}
              data-testid={`targets-shop-target-${c.metric}`}
            >
              {c.label}
            </span>
          ))}
        </div>
      )}

      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-[13px] font-semibold">Split across the months</div>
          <div role="group" aria-label="How to split" className={GROUP}>
            {SPLITS.map((s) => (
              <SegButton key={s.value} on={editor.split === s.value} onClick={() => p.onSplit(s.value)} testId={`targets-split-${s.value}`}>
                {s.label}
              </SegButton>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-6 gap-2.5">
          {MONTH_SHORT.map((m, i) => (
            <label key={m} className="flex flex-col gap-1 text-[12px] text-[#4B5563]">
              {m}
              <input
                type="text"
                inputMode="numeric"
                value={editor.months[i] ? String(editor.months[i]) : ""}
                onChange={(e) => p.onMonth(i, parseWhole(e.target.value))}
                className={cn("box-border h-11 w-full rounded-[10px] border border-[#CBD5E1] px-2.5 text-[14px] text-[#1F2937]", FOCUS)}
                data-testid={`targets-month-${i + 1}`}
              />
            </label>
          ))}
        </div>
        <p className="mb-0 mt-2.5 text-[13px] text-[#4B5563]" data-testid="targets-check">
          {checkText(editor)}
        </p>
      </div>

      {hasBreakEven(row, editor.metric) && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-3 text-[13px]" data-testid="targets-break-even">
          <b className="font-semibold">Break-even</b>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
            Year break-even {editor.year}
            <input
              type="text"
              inputMode="numeric"
              value={breakEvenTotal(editor) ? String(breakEvenTotal(editor)) : ""}
              onChange={(e) => p.onBreakEvenAnnual(parseWhole(e.target.value))}
              className={cn(INPUT, "w-[170px] font-semibold")}
              data-testid="targets-break-even-annual"
            />
          </label>
          <div className="grid grid-cols-6 gap-2.5">
            {MONTH_SHORT.map((m, i) => (
              <label key={m} className="flex flex-col gap-1 text-[12px] text-[#4B5563]">
                {m}
                <input
                  type="text"
                  inputMode="numeric"
                  value={editor.breakEven[i] ? String(editor.breakEven[i]) : ""}
                  onChange={(e) => p.onBreakEvenMonth(i, parseWhole(e.target.value))}
                  className={cn("box-border h-11 w-full rounded-[10px] border border-[#CBD5E1] bg-white px-2.5 text-[14px] text-[#1F2937]", FOCUS)}
                  data-testid={`targets-break-even-month-${i + 1}`}
                />
              </label>
            ))}
          </div>
          <p className="m-0 text-[13px] text-[#4B5563]" data-testid="targets-break-even-check">
            {breakEvenCheckText(editor)}
          </p>
        </div>
      )}

      {row.kind === "homeworker" && (
        <div className="flex flex-wrap items-end gap-[18px] rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5" data-testid="targets-bonus">
          <div className="flex-[1_1_220px]">
            <b className="font-semibold">Homeworker bonus</b>
            <div className="text-[13px] text-[#4B5563]">Extra commission paid when the target is hit</div>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
            At target, %
            <input
              type="text"
              inputMode="decimal"
              value={editor.bonus1}
              onChange={(e) => p.onBonus("bonus1", e.target.value)}
              className={cn(INPUT, "w-[100px] font-normal")}
              data-testid="targets-bonus-target"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
            At stretch, %
            <input
              type="text"
              inputMode="decimal"
              value={editor.bonus2}
              onChange={(e) => p.onBonus("bonus2", e.target.value)}
              className={cn(INPUT, "w-[100px] font-normal")}
              data-testid="targets-bonus-stretch"
            />
          </label>
        </div>
      )}

      {preview && (
        <div className="rounded-xl border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-3 text-[13px]" data-testid="targets-shop-preview">
          <b className="font-semibold">How this shop target will be shared</b>
          {preview.refusal ? (
            <p role="alert" className="mb-0 mt-1.5 font-semibold text-[#B91C1C]" data-testid="targets-preview-refusal">
              {preview.refusal}
            </p>
          ) : (
            <>
              <ul className="m-0 mt-1.5 list-none p-0" data-testid="targets-preview-list">
                {preview.sellers.map((p) => (
                  <li key={p.userId} data-testid={`targets-preview-${p.userId}`}>
                    {previewLine(p)}
                  </li>
                ))}
                {preview.kept.map((k) => (
                  <li key={k.userId} data-testid={`targets-preview-kept-${k.userId}`}>
                    {previewKeptLine(k)}
                  </li>
                ))}
              </ul>
              <details className="mt-2" data-testid="targets-preview-details">
                <summary className="cursor-pointer font-semibold text-[#B45309]">Month by month</summary>
                <div className="mt-1.5 overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse text-[12px]">
                    <thead>
                      <tr>
                        <th className="py-1 text-left font-semibold">Name</th>
                        {MONTH_SHORT.map((m) => (
                          <th key={m} className="py-1 text-right font-semibold">
                            {m}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sellers.map((p) => (
                        <tr key={p.userId}>
                          <td className="py-0.5">{p.name}</td>
                          {p.months.map((v, i) => (
                            <td
                              key={i}
                              className={cn("py-0.5 text-right", p.handMonths.includes(i + 1) && "font-semibold text-[#92400E]")}
                              title={p.handMonths.includes(i + 1) ? "Set by hand, kept" : undefined}
                              data-testid={`targets-preview-month-${p.userId}-${i + 1}`}
                            >
                              {v}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </div>
      )}

      {overrideTools && (
        <div className="flex flex-col gap-2.5" data-testid="targets-override">
          {ownFigure && (
            <p className="m-0 text-[13px] text-[#4B5563]" data-testid="targets-own-figure">
              {ownFigure}
            </p>
          )}
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
            Note (why this was changed)
            <textarea
              value={editor.note}
              maxLength={MAX_NOTE}
              rows={2}
              onChange={(e) => p.onNote(e.target.value)}
              className={cn("box-border w-full resize-y rounded-xl border border-[#CBD5E1] px-3 py-2.5 text-[14px] font-normal", FOCUS)}
              data-testid="targets-note"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={p.onSave}
          disabled={p.saving || (!!preview?.refusal && !isBreakEvenOnlyChange(editor))}
          title={preview?.refusal && !isBreakEvenOnlyChange(editor) ? preview.refusal : undefined}
          className={cn("h-12 cursor-pointer rounded-xl border-0 bg-[#F59E0B] px-6 text-[15px] font-bold text-[#1F2D44] disabled:cursor-not-allowed disabled:opacity-60", FOCUS)}
          data-testid="targets-save"
        >
          Save target
        </button>
        <button
          type="button"
          onClick={p.onReset}
          className={cn("h-12 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-[18px] font-semibold text-[#1F2937]", FOCUS)}
          data-testid="targets-reset"
        >
          Reset
        </button>
        {handSet && (
          <button
            type="button"
            onClick={() => setConfirmAuto(true)}
            disabled={p.autoing || p.saving}
            className={cn("h-12 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-[18px] font-semibold text-[#1F2937] disabled:cursor-not-allowed disabled:opacity-60", FOCUS)}
            data-testid="targets-auto"
          >
            Back to automatic
          </button>
        )}
        {canUndo && (
          <button
            type="button"
            onClick={() => setConfirmUndo(true)}
            disabled={p.undoing || p.saving}
            className={cn("h-12 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-[18px] font-semibold text-[#1F2937] disabled:cursor-not-allowed disabled:opacity-60", FOCUS)}
            data-testid="targets-undo"
          >
            Undo to their own figure
          </button>
        )}
        <span role="status" className="text-[13px] font-semibold text-[#047857]" data-testid="targets-saved">
          {p.savedMessage}
        </span>
        {p.saveError && (
          <span role="alert" className="text-[13px] font-semibold text-[#B91C1C]" data-testid="targets-save-error">
            {p.saveError}
          </span>
        )}
      </div>
      {handSet && (
        <AlertDialog open={confirmAuto} onOpenChange={(open) => !p.autoing && setConfirmAuto(open)}>
          <AlertDialogContent data-testid="targets-auto-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle>Put {row.name} back to automatic?</AlertDialogTitle>
              <AlertDialogDescription>
                Their figure will be re-shared equally with the rest of the shop. The shop total stays the same. Unsaved edits in this form are lost.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={p.autoing} data-testid="targets-auto-cancel">
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmAuto(false);
                  p.onAuto();
                }}
                disabled={p.autoing}
                data-testid="targets-auto-confirm"
              >
                Back to automatic
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {canUndo && (
        <AlertDialog open={confirmUndo} onOpenChange={(open) => !p.undoing && setConfirmUndo(open)}>
          <AlertDialogContent data-testid="targets-undo-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle>Put {row.name} back to their own figure?</AlertDialogTitle>
              <AlertDialogDescription>
                Your change to their {editor.year} profit target is removed and {ownFigure ? ownFigure.replace("Their own target", "their own target") : "their own target"} counts again. Unsaved edits in this form are lost.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={p.undoing} data-testid="targets-undo-cancel">
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmUndo(false);
                  p.onUndo();
                }}
                disabled={p.undoing}
                data-testid="targets-undo-confirm"
              >
                Undo
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  );
}
