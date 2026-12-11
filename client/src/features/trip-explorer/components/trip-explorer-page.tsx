import { useMemo, useState } from "react";
import { selectedTransactionIds } from "../state/trip-reducer";
import { useTripExplorer } from "../state/use-trip-explorer";
import { ukDay } from "../lib/trip-format";
import { BoardLayout } from "./board/board-layout";
import { BulkBar } from "./bulk/bulk-bar";
import { ReassignDialog } from "./bulk/reassign-dialog";
import { CalendarLayout } from "./calendar/calendar-layout";
import { CardsLayout } from "./cards/cards-layout";
import { DetailPanel } from "./detail/detail-panel";
import { FilterPanel } from "./filters/filter-panel";
import { TableOptions } from "./filters/table-options";
import { Toolbar } from "./filters/toolbar";
import { ViewsRow } from "./filters/views-row";
import { PageHeader } from "./page-header";
import { StatusStrip } from "./status-strip";
import { ChartsLayout } from "./summary/charts-layout";
import { GlanceStrip } from "./summary/glance-strip";
import { SectionTiles } from "./summary/section-tiles";
import { TripTable } from "./table/trip-table";

/** The Trip Explorer screen: every enquiry, quote and booking, in five layouts. */
export function TripExplorerPage() {
  const model = useTripExplorer();
  const { state, dispatch, options, showAgents, prefs, summaryQuery } = model;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const year = useMemo(() => Number(ukDay(new Date()).slice(0, 4)), []);

  const closeReassign = () => {
    setReassignOpen(false);
    model.resetReassign();
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 text-sm text-[#111827]" data-testid="page-trip-explorer">
      <PageHeader
        seesTeam={showAgents}
        exporting={model.exporting}
        saving={model.savingView}
        onExport={() => model.runExport([])}
        onSaveView={model.saveCurrentView}
      />

      <SectionTiles selected={state.filters.kind} sections={summaryQuery.data?.sections} onPick={(kind) => dispatch({ type: "setKind", kind })} />

      <ViewsRow activeId={model.activeView} saved={model.views} onPick={model.replaceFilters} onRemove={model.removeView} />

      <div className="flex flex-col gap-3 rounded-[18px] border border-[#E3E8EF] bg-white p-3">
        <Toolbar
          query={state.filters.q}
          filterCount={model.filterCount}
          filtersOpen={filtersOpen}
          hasActive={model.hasActiveFilters}
          layout={state.layout}
          resetKey={state.filtersEpoch}
          onQuery={(q) => dispatch({ type: "patchFilters", patch: { q } })}
          onToggleFilters={() => setFiltersOpen((open) => !open)}
          onClear={() => dispatch({ type: "clearAll" })}
          onLayout={model.setLayout}
        />
        {filtersOpen && (
          <FilterPanel
            filters={state.filters}
            options={options}
            showAgents={showAgents}
            year={year}
            onPatch={(patch) => dispatch({ type: "patchFilters", patch })}
          />
        )}
        {state.layout === "table" && (
          <TableOptions
            groupBy={state.groupBy}
            columns={prefs.columns}
            dense={prefs.dense}
            showAgents={showAgents}
            onGroup={(groupBy) => dispatch({ type: "setGroupBy", groupBy })}
            onToggleColumn={model.toggleCol}
            onToggleDense={() => model.updatePrefs({ dense: !prefs.dense })}
          />
        )}
      </div>

      <StatusStrip message={state.message} />

      <BulkBar
        count={model.selectedIds.length}
        canReassign={options?.canReassign === true}
        onExportSelected={() => model.runExport(model.selectedIds)}
        onReassign={() => setReassignOpen(true)}
        onClear={() => dispatch({ type: "clearSelection" })}
      />

      <div className="w-full min-w-0">
        {state.layout === "table" && <TripTable model={model} />}
        {state.layout === "cards" && <CardsLayout model={model} />}
        {state.layout === "board" && <BoardLayout model={model} />}
        {state.layout === "calendar" && <CalendarLayout model={model} />}
        {state.layout === "summary" && <ChartsLayout model={model} />}
      </div>

      <GlanceStrip totals={summaryQuery.data?.totals} />

      {model.detailRow && <DetailPanel row={model.detailRow} onClose={() => dispatch({ type: "closeDetail" })} />}

      <ReassignDialog
        open={reassignOpen}
        agents={options?.agents ?? []}
        dealCount={selectedTransactionIds(state).length}
        pending={model.reassigning}
        error={model.reassignError}
        onConfirm={(agentId) => model.reassignSelected(agentId, closeReassign)}
        onClose={closeReassign}
      />
    </div>
  );
}
