import { useState } from "react";
import { NoOrganisationCard } from "@/components/shared/no-organisation-card";
import { CardNote } from "@/components/shared/card-note";
import { requestErrorCode, requestErrorMessage, requestErrorStatus } from "@/lib/request-error";
import { useTargetsPage } from "../state/use-targets-page";
import { buildAttention } from "../lib/attention";
import { buildPaceRows } from "../lib/pace";
import { buildPlanKpis, buildYearKpis, clockOf } from "../lib/grid-model";
import type { GridRow } from "../types";
import { AttentionCard } from "./attention-card";
import { HistoryCard } from "./history-card";
import { PaceCard } from "./pace-card";
import { TargetEditor } from "./target-editor";
import { TargetsGridCard } from "./targets-grid-card";
import { TargetsHero } from "./targets-hero";

const PAGE = "text-compact -m-4 flex min-h-full min-w-0 flex-col gap-6 bg-social-page p-4 md:-m-6 md:px-8 md:pb-12 md:pt-7";
const NO_ORGANISATION_CODE = "NO_ORGANISATION";
// The targets server sends this 403 without a code, so its message is matched too.
const NO_ORGANISATION_MESSAGE = "Organisation context required";

function isNoOrganisation(error: unknown): boolean {
  if (requestErrorStatus(error) !== 403) return false;
  return requestErrorCode(error) === NO_ORGANISATION_CODE || requestErrorMessage(error, "") === NO_ORGANISATION_MESSAGE;
}

/** /agency/targets: monthly targets for shops, agents and homeworkers, with the editor beside the month view. */
export function AgencyTargetsPage() {
  const s = useTargetsPage();
  const [now] = useState(() => new Date());

  // A platform admin with no agency in context gets a 403 with this code; any other failure shows a normal note.
  if (s.base.isError && isNoOrganisation(s.base.error)) {
    return (
      <div className={PAGE} data-testid="targets-page">
        <NoOrganisationCard page="page" testId="targets-no-org" />
      </div>
    );
  }

  const failure = [s.base, s.thisGrid, s.nextGrid].find((q) => q.isError);
  const thisGrid = s.thisGrid.data;
  const nextGrid = s.nextGrid.data;
  const ready = s.currentYear !== null && thisGrid && nextGrid;

  if (!ready) {
    return (
      <div className={PAGE} data-testid="targets-page">
        <TargetsHero
          years={[]}
          year={0}
          onYear={() => undefined}
          kpis={null}
          errorMessage={failure ? requestErrorMessage(failure.error, "Couldn't load targets. Please try again in a moment.") : null}
          now={now}
        />
        {!failure && <CardNote testId="targets-loading">Loading targets…</CardNote>}
      </div>
    );
  }

  const currentYear = thisGrid.currentYear;
  const year = currentYear + s.offset;
  const mode = s.offset === 0 ? "actual" : "plan";
  const clock = clockOf(thisGrid);
  const rows = s.offset === 0 ? thisGrid.rows : nextGrid.rows;
  const kpis = s.offset === 0 ? buildYearKpis(thisGrid.rows, s.metric, year, clock) : buildPlanKpis(nextGrid.rows, thisGrid.rows, s.metric, year);

  const edit = (row: GridRow) => {
    s.open(row.key, year);
    document.getElementById("set")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className={PAGE} data-testid="targets-page">
      <TargetsHero
        years={[currentYear, currentYear + 1]}
        year={year}
        onYear={(y) => s.setOffset(y === currentYear ? 0 : 1)}
        kpis={kpis}
        errorMessage={null}
        now={now}
      />
      <TargetsGridCard
        rows={rows}
        year={year}
        mode={mode}
        clock={clock}
        view={s.view}
        onView={s.setView}
        metric={s.metric}
        onMetric={s.setMetric}
        selectedKey={s.touched && s.editor ? s.editor.key : null}
        onEdit={edit}
      />
      <div className="flex flex-wrap items-start gap-[22px]">
        {s.editor && s.editorRow && (
          <TargetEditor
            editor={s.editor}
            row={s.editorRow}
            rows={s.editorRows}
            onWho={(key) => s.open(key, s.editor?.year ?? year)}
            onAnnual={s.setAnnual}
            onStretch={(n) => s.patch((e) => ({ ...e, stretch: n }))}
            onBonus={(which, value) => s.patch((e) => ({ ...e, [which]: value }))}
            onNote={(value) => s.patch((e) => ({ ...e, note: value }))}
            onSplit={s.setSplit}
            onMonth={s.setMonthValue}
            onBreakEvenAnnual={s.setBreakEvenAnnual}
            onBreakEvenMonth={s.setBreakEvenMonth}
            onSave={s.submit}
            onReset={s.reset}
            onUndo={s.undoOverride}
            onAuto={s.backToAutomatic}
            autoing={s.reverting}
            undoing={s.undoing}
            saving={s.saving}
            savedMessage={s.savedMessage}
            saveError={s.saveError}
          />
        )}
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-[22px]">
          <AttentionCard items={buildAttention(thisGrid.rows, nextGrid.rows, nextGrid.year, clock)} />
          <PaceCard year={currentYear} rows={buildPaceRows(thisGrid.rows, clock)} />
          <HistoryCard data={s.history.data} isError={s.history.isError} error={s.history.error} />
        </div>
      </div>
    </div>
  );
}
