import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { TRIP_LIMITS, type TripFilters, type TripRow } from "@shared/trip-explorer/trip-explorer.contract";
import { useCurrentUser } from "@/hooks/queries";
import { requestErrorMessage } from "@/lib/request-error";
import {
  useDeleteTripView,
  useSaveTripView,
  useTripBoard,
  useTripCalendar,
  useTripExport,
  useTripItems,
  useTripOptions,
  useTripReassign,
  useTripSummary,
  useTripViews,
} from "../api/use-trip-explorer";
import { exportColumns, toggleColumn, visibleColumns, type TripColumnKey } from "../lib/trip-columns";
import { activeFilterCount } from "../lib/trip-filter-options";
import type { TripListParams } from "../lib/trip-query";
import { liveDetailRow } from "../lib/trip-detail";
import { exportMessage } from "../lib/trip-export";
import { clampPage, pageCount } from "../lib/trip-summary";
import { activeViewId, atViewLimit, nextViewName } from "../lib/trip-views";
import { initialTripState, selectedIds, selectedTransactionIds, tripReducer, type TripLayout } from "./trip-reducer";
import { useTripPrefs } from "./use-trip-prefs";

/** Everything the Trip Explorer screen shows or does, in one place. */
export function useTripExplorer() {
  const { data: user } = useCurrentUser();
  const { prefs, key: prefsKey, update: updatePrefs } = useTripPrefs(user?.id);
  const [state, dispatch] = useReducer(tripReducer, prefs.layout, initialTripState);

  // The user's saved layout arrives with their id, after the first render: show it (the columns and density follow `prefs`).
  const firstKey = useRef(prefsKey);
  useEffect(() => {
    if (firstKey.current === prefsKey) return;
    firstKey.current = prefsKey;
    dispatch({ type: "restoreLayout", layout: prefs.layout });
  }, [prefsKey, prefs.layout]);

  const optionsQuery = useTripOptions();
  const options = optionsQuery.data;
  const showAgents = (options?.agents.length ?? 0) > 1;
  const columns = useMemo(() => visibleColumns(prefs.columns, showAgents), [prefs.columns, showAgents]);

  const pageSize = state.layout === "cards" ? TRIP_LIMITS.cardsPageSize : TRIP_LIMITS.pageSize;
  const groupBy = state.layout === "table" ? state.groupBy : "none";
  const list: TripListParams = { sort: state.sort, dir: state.dir, groupBy, page: state.page, pageSize };

  const itemsQuery = useTripItems(state.filters, list, state.layout === "table" || state.layout === "cards");
  const summaryQuery = useTripSummary(state.filters, groupBy);
  const boardQuery = useTripBoard(state.filters, state.layout === "board");
  const calendarQuery = useTripCalendar(state.filters, state.layout === "calendar");
  const viewsQuery = useTripViews();
  const saveView = useSaveTripView();
  const deleteView = useDeleteTripView();
  const reassign = useTripReassign();
  const exporter = useTripExport();

  const agentNames = useMemo(() => new Map((options?.agents ?? []).map((a) => [a.id, a.name] as const)), [options]);
  const detailRow = useMemo(
    () =>
      liveDetailRow(state.detail, [
        itemsQuery.data?.items,
        ...(boardQuery.data?.columns.map((c) => c.items) ?? []),
        ...(calendarQuery.data?.months.map((m) => m.items) ?? []),
      ]),
    [state.detail, itemsQuery.data, boardQuery.data, calendarQuery.data],
  );

  const views = viewsQuery.data ?? [];
  const total = itemsQuery.data?.total ?? 0;

  // A page that no longer exists (after a reassign, say) falls back to the last one.
  useEffect(() => {
    if (itemsQuery.data && itemsQuery.data.total > 0 && state.page > pageCount(total, pageSize)) {
      dispatch({ type: "setPage", page: clampPage(state.page, total, pageSize) });
    }
  }, [itemsQuery.data, state.page, total, pageSize]);

  const fail = useCallback((err: unknown, fallback: string) => {
    dispatch({ type: "setMessage", message: { text: requestErrorMessage(err, fallback), tone: "error" } });
  }, []);

  const setLayout = useCallback(
    (layout: TripLayout) => {
      dispatch({ type: "setLayout", layout });
      updatePrefs({ layout });
    },
    [updatePrefs],
  );

  const toggleCol = useCallback(
    (column: TripColumnKey) => updatePrefs({ columns: toggleColumn(prefs.columns, column) }),
    [prefs.columns, updatePrefs],
  );

  const runExport = useCallback(
    (ids: readonly string[]) => {
      exporter.mutate(
        { filters: state.filters, sort: state.sort, dir: state.dir, columns: exportColumns(columns), ids },
        {
          onSuccess: (counts) => {
            // The server says how many rows it wrote; the estimate is only for a response without the header.
            const estimate = ids.length > 0 ? ids.length : Math.min(summaryQuery.data?.totals.count ?? 0, TRIP_LIMITS.exportMaxRows);
            dispatch({ type: "setMessage", message: { text: exportMessage(counts, estimate), tone: "success" } });
          },
          onError: (err) => fail(err, "The CSV could not be downloaded. Please try again."),
        },
      );
    },
    [exporter, state.filters, state.sort, state.dir, columns, summaryQuery.data, fail],
  );

  const saveCurrentView = useCallback(() => {
    if (atViewLimit(views)) {
      dispatch({
        type: "setMessage",
        message: { text: `You can keep up to ${TRIP_LIMITS.savedViewsMax} saved views. Remove one to save another.`, tone: "error" },
      });
      return;
    }
    const name = nextViewName(views.map((v) => v.name));
    saveView.mutate(
      { name, filters: state.filters },
      {
        onSuccess: () =>
          dispatch({ type: "setMessage", message: { text: `View saved as “${name}”. It’s in the Views row.`, tone: "success" } }),
        onError: (err) => fail(err, "The view could not be saved. Please try again."),
      },
    );
  }, [views, saveView, state.filters, fail]);

  const removeView = useCallback(
    (id: string) => {
      deleteView.mutate(id, { onError: (err) => fail(err, "The view could not be removed. Please try again.") });
    },
    [deleteView, fail],
  );

  const reassignSelected = useCallback(
    (agentId: string, onDone: () => void) => {
      reassign.mutate(
        { transactionIds: selectedTransactionIds(state), agentId },
        {
          onSuccess: (result) => {
            const failed = result.failed.length;
            dispatch({
              type: "setMessage",
              message: { text: `Moved ${result.moved}. ${failed} could not be moved.`, tone: result.moved === 0 && failed > 0 ? "error" : "success" },
            });
            dispatch({ type: "clearSelection" });
            onDone();
          },
          onError: (err) => fail(err, "The deals could not be reassigned. Please try again."),
        },
      );
    },
    [reassign, state, fail],
  );

  const replaceFilters = useCallback((filters: TripFilters) => dispatch({ type: "replaceFilters", filters }), []);
  const openDetail = useCallback((row: TripRow) => dispatch({ type: "openDetail", row }), []);

  return {
    state,
    dispatch,
    prefs,
    updatePrefs,
    columns,
    showAgents,
    options,
    agentNames,
    detailRow,
    optionsQuery,
    itemsQuery,
    summaryQuery,
    boardQuery,
    calendarQuery,
    views,
    pageSize,
    filterCount: activeFilterCount(state.filters),
    hasActiveFilters: activeFilterCount(state.filters) > 0 || state.filters.q.trim() !== "",
    activeView: activeViewId(state.filters, views),
    selectedIds: selectedIds(state),
    exporting: exporter.isPending,
    savingView: saveView.isPending,
    reassigning: reassign.isPending,
    reassignError: reassign.error ? requestErrorMessage(reassign.error, "The deals could not be reassigned.") : null,
    resetReassign: reassign.reset,
    setLayout,
    toggleCol,
    runExport,
    saveCurrentView,
    removeView,
    reassignSelected,
    replaceFilters,
    openDetail,
  };
}

export type TripExplorerModel = ReturnType<typeof useTripExplorer>;
