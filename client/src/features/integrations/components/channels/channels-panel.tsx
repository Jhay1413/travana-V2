import { Loader2, Search } from "lucide-react";
import { SHOW_OPTIONS, type ShowFilter } from "../../lib/channel-filter";
import type { TypeSummary } from "../../lib/channel-view";
import { H2 } from "../page-classes";
import { ChannelCard } from "./channel-card";

interface ChannelsPanelProps {
  summaries: TypeSummary[];
  /** The cards after search and status filter. */
  visible: TypeSummary[];
  selectedType: string | null;
  pendingType: string | null;
  loading: boolean;
  failed: boolean;
  query: string;
  show: ShowFilter;
  onQuery: (q: string) => void;
  onShow: (s: ShowFilter) => void;
  onOpen: (type: string) => void;
}

/** "Social and messaging": search, the status control and the grid of channel cards. */
export function ChannelsPanel({ summaries, visible, selectedType, pendingType, loading, failed, query, show, onQuery, onShow, onOpen }: ChannelsPanelProps) {
  return (
    <section aria-labelledby="ig-all" className="flex min-w-0 flex-[1.6_1_620px] flex-col gap-4" data-testid="integrations-channels">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ig-all" className={H2}>
          Social and messaging
        </h2>
        <label className="flex h-[44px] min-w-[240px] items-center gap-2 rounded-[12px] border border-[#CBD5E1] bg-white px-3">
          <Search className="h-4 w-4 text-[#4B5563]" aria-hidden />
          <span className="sr-only">Search channels</span>
          <input
            type="search"
            placeholder="Search channels"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
            data-testid="input-integrations-search"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <div role="group" aria-label="Status" className="flex gap-1 rounded-[12px] bg-[#E9EDF3] p-1">
          {SHOW_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={show === o.id}
              onClick={() => onShow(o.id)}
              className={`min-h-[36px] cursor-pointer rounded-[10px] border-0 px-3 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2 ${
                show === o.id ? "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]" : "bg-transparent text-[#4B5563]"
              }`}
              data-testid={`seg-integrations-${o.id}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <div className="flex items-center gap-2 rounded-[16px] bg-white px-5 py-8 text-[13px] text-[#4B5563]" data-testid="integrations-loading">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading channels…
        </div>
      ) : failed ? (
        <p className="m-0 rounded-[16px] bg-white p-5 text-[#B91C1C]" role="alert" data-testid="integrations-channels-error">
          Couldn't load your channels. Refresh to try again.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {visible.map((s) => (
              <ChannelCard key={s.type} summary={s} selected={s.type === selectedType} pendingType={pendingType} onOpen={onOpen} />
            ))}
          </div>
          {visible.length === 0 && summaries.length > 0 && (
            <p className="m-0 rounded-[16px] bg-white p-5 text-[#4B5563]" data-testid="integrations-no-match">
              Nothing matches. Try another search.
            </p>
          )}
        </>
      )}
    </section>
  );
}
