import { activityRows, RESULT_PILLS } from "../../lib/activity-row";
import type { ActivityEvent } from "@shared/integrations/integrations-activity.contract";
import { BTN_OUTLINE_SMALL, H2, PAGE_CARD } from "../page-classes";

/** "Recent activity": up to seven real events, newest first. */
export function ActivityCard({ events, loading, failed, onRetry }: { events: ActivityEvent[] | undefined; loading: boolean; failed: boolean; onRetry: () => void }) {
  const rows = activityRows(events);
  return (
    <section aria-labelledby="ig-act" className={`${PAGE_CARD} flex-[1.6_1_620px] p-[22px]`} data-testid="integrations-activity">
      <h2 id="ig-act" className={H2}>
        Recent activity
      </h2>
      <p className="m-0 mb-2 mt-0.5 text-[#4B5563]">The latest events across your channels</p>
      {loading ? (
        <p className="m-0 border-t border-[#F1F4F8] py-2.5 text-[13px] text-[#4B5563]" role="status" data-testid="activity-loading">
          Loading…
        </p>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-[#F1F4F8] py-2.5" data-testid="activity-error">
          <p className="m-0 text-[13px] text-[#B91C1C]" role="alert">
            Activity could not be loaded.
          </p>
          <button type="button" className={BTN_OUTLINE_SMALL} onClick={onRetry} data-testid="button-activity-retry">
            Try again
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="m-0 border-t border-[#F1F4F8] py-2.5 text-[13px] text-[#4B5563]" data-testid="activity-empty">
          Nothing yet.
        </p>
      ) : (
        rows.map((r, n) => {
          const pill = RESULT_PILLS[r.result];
          return (
            <div key={r.id} className="grid grid-cols-[90px_minmax(0,1fr)_auto] items-center gap-3 border-t border-[#F1F4F8] py-2.5" data-testid={`row-activity-${n}`}>
              <span className="text-[12px] text-[#4B5563]">{r.time}</span>
              <span>
                <b className="font-semibold">{r.name}</b> <span className="text-[#374151]">{r.what}</span>
              </span>
              <span className="whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ background: pill.bg, color: pill.fg }}>
                {pill.label}
              </span>
            </div>
          );
        })
      )}
    </section>
  );
}
