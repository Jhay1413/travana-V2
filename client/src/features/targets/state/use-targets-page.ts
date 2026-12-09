import { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { londonYearMonth } from "@/lib/london-day";
import { requestErrorMessage } from "@/lib/request-error";
import { useClearHandSet, useRevertHomeworkerOverride, useSaveGridRow } from "../api/use-targets-mutations";
import { targetsGridKeys, useTargetsGrid, useTargetsHistory } from "../api/use-targets-queries";
import { buildSaveInput, editorFor, markSaved, initialRow, resolveEditor, withAnnual, withBreakEvenAnnual, withBreakEvenMonth, withMonth, withSplit, type EditorState } from "../lib/editor";
import { viewFromPath } from "../lib/routes";
import type { GridView } from "../lib/grid-model";
import type { SplitMode } from "../lib/splits";
import type { GridRow, TargetMetric, TargetsGrid } from "../types";

export const SAVED_MESSAGE = "Saved. The month view now shows it.";
export const UNDONE_MESSAGE = "Put back to their own figure.";
export const AUTO_MESSAGE = "Back to automatic. The figures stay as they are until the shop is saved again.";
const NO_ROWS: readonly GridRow[] = [];

/** Everything the Targets page needs: the three grids, the grid controls, the editor and saving. */
export function useTargetsPage() {
  const { toast } = useToast();
  const [location] = useLocation();
  const guess = useMemo(() => londonYearMonth(new Date()).year, []);
  // The server says which year is "this year" (London); the first request only has to land on a valid year.
  const base = useTargetsGrid(guess);
  const currentYear = base.data?.currentYear ?? null;
  const thisGrid = useTargetsGrid(currentYear);
  const nextGrid = useTargetsGrid(currentYear === null ? null : currentYear + 1);
  const history = useTargetsHistory();

  const [offset, setOffset] = useState<0 | 1>(0);
  const [view, setView] = useState<GridView>(() => viewFromPath(location));
  const [metric, setMetric] = useState<TargetMetric>("profit");
  const [ed, setEd] = useState<EditorState | null>(null);
  const [savedMessage, setSavedMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const save = useSaveGridRow();
  const revert = useRevertHomeworkerOverride();
  const clearHand = useClearHandSet();
  const qc = useQueryClient();

  const thisRows = thisGrid.data?.rows ?? NO_ROWS;
  const nextRows = nextGrid.data?.rows ?? NO_ROWS;
  const rowsFor = useCallback((year: number): readonly GridRow[] => (year === currentYear ? thisRows : nextRows), [currentYear, thisRows, nextRows]);

  const initial = useMemo(() => {
    const row = initialRow(nextRows);
    return row && currentYear !== null ? editorFor(row, "profit", currentYear + 1) : null;
  }, [nextRows, currentYear]);
  // If the edited row is gone after a refetch (e.g. a deactivated agent), fall back to the default row.
  const editor = resolveEditor(ed, rowsFor, initial);

  // Only needed for "Last year +10%" on this year's targets; next year's "last year" is the grid already loaded.
  const previousYear = editor && currentYear !== null ? editor.year - 1 : null;
  const prevGrid = useTargetsGrid(previousYear !== null && previousYear !== currentYear ? previousYear : null);
  const previousRows = previousYear === currentYear ? thisRows : (prevGrid.data?.rows ?? NO_ROWS);

  const editorRows = editor ? rowsFor(editor.year) : NO_ROWS;
  const editorRow = editor ? editorRows.find((r) => r.key === editor.key) : undefined;
  const previousRow = editor ? previousRows.find((r) => r.key === editor.key) : undefined;

  const clearMessages = () => {
    setSavedMessage("");
    setSaveError("");
  };

  const open = (key: string, year: number) => {
    const row = rowsFor(year).find((r) => r.key === key);
    if (!row) return;
    setEd(editorFor(row, "profit", year));
    clearMessages();
  };

  const patch = (change: (s: EditorState) => EditorState) => {
    if (!editor) return;
    setEd(change(editor));
    clearMessages();
  };

  const setAnnual = (n: number) => patch((s) => withAnnual(s, n, previousRow));
  const setSplit = (mode: SplitMode) => patch((s) => withSplit(s, mode, previousRow));
  const setMonthValue = (i: number, n: number) => patch((s) => withMonth(s, i, n));
  const setBreakEvenAnnual = (n: number) => patch((s) => withBreakEvenAnnual(s, n));
  const setBreakEvenMonth = (i: number, n: number) => patch((s) => withBreakEvenMonth(s, i, n));

  const submit = () => {
    if (!editor || !editorRow) return;
    clearMessages();
    const built = buildSaveInput(editor, editorRow);
    if (!built.ok) {
      setSaveError(built.message);
      return;
    }
    save.mutate(built.input, {
      onSuccess: () => {
        setEd(markSaved(editor));
        setSavedMessage(SAVED_MESSAGE);
        if (currentYear !== null) setOffset(editor.year === currentYear ? 0 : 1);
        setMetric(editor.metric);
      },
      onError: (err) => {
        const message = requestErrorMessage(err, "Couldn't save the target. Please try again in a moment.");
        setSaveError(message);
        toast({ title: "Couldn't save the target", description: message, variant: "destructive" });
      },
    });
  };

  /** Puts the open homeworker's profit target back to their own figure, then reloads the row from the fresh grid. */
  const undoOverride = () => {
    if (!editor || !editorRow?.userId) return;
    clearMessages();
    const { key, metric: m, year } = editor;
    revert.mutate(
      { userId: editorRow.userId, year },
      {
        onSuccess: () => {
          const fresh = qc.getQueryData<TargetsGrid>(targetsGridKeys.grid(year))?.rows.find((r) => r.key === key);
          if (!fresh) {
            setSaveError("Their figure was put back, but this page could not reload. Refresh the page to see it.");
            return;
          }
          setEd(editorFor(fresh, m, year));
          setSavedMessage(UNDONE_MESSAGE);
        },
        onError: (err) => {
          const message = requestErrorMessage(err, "Couldn't undo the change. Please try again in a moment.");
          setSaveError(message);
          toast({ title: "Couldn't undo the change", description: message, variant: "destructive" });
        },
      },
    );
  };

  /** "Back to automatic" for the open shop agent: clears their set-by-hand marks for the editor's year, then reloads the row. */
  const backToAutomatic = () => {
    if (!editor || !editorRow?.userId) return;
    clearMessages();
    const { key, metric: m, year } = editor;
    clearHand.mutate(
      { userId: editorRow.userId, branchId: editorRow.branchId, year },
      {
        onSuccess: () => {
          const fresh = qc.getQueryData<TargetsGrid>(targetsGridKeys.grid(year))?.rows.find((r) => r.key === key);
          if (!fresh) {
            setSaveError("Back to automatic was saved, but this page could not reload. Refresh the page to see it.");
            return;
          }
          setEd(editorFor(fresh, m, year));
          setSavedMessage(AUTO_MESSAGE);
        },
        onError: (err) => {
          const message = requestErrorMessage(err, "Couldn't put this back to automatic. Please try again in a moment.");
          setSaveError(message);
          toast({ title: "Couldn't put this back to automatic", description: message, variant: "destructive" });
        },
      },
    );
  };

  return {
    base,
    currentYear,
    thisGrid,
    nextGrid,
    history,
    offset,
    setOffset,
    view,
    setView,
    metric,
    setMetric,
    editor,
    editorRow,
    editorRows,
    touched: ed !== null && editor === ed,
    open,
    setAnnual,
    setSplit,
    setMonthValue,
    setBreakEvenAnnual,
    setBreakEvenMonth,
    patch,
    reset: () => editor && open(editor.key, editor.year),
    submit,
    backToAutomatic,
    reverting: clearHand.isPending,
    undoOverride,
    undoing: revert.isPending,
    saving: save.isPending,
    savedMessage,
    saveError,
  };
}
