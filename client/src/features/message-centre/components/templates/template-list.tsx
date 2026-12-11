import { RefreshCw } from "lucide-react";
import { listRowModel } from "../../lib/template-list";
import type { MessageTemplateItem } from "../../types";
import { BTN_PRIMARY_SMALL, CARD, CARD_PAD_LIST, H2, LINK_BUTTON, MONO, NOTE_BOX } from "../classes";
import { ListButton } from "../list-button";
import { StatusPill } from "../status-pill";

interface TemplateListProps {
  items: readonly MessageTemplateItem[];
  loading: boolean;
  error: string | null;
  selectedKey: string | null;
  syncing: boolean;
  canSync: boolean;
  onSelect: (key: string) => void;
  onNew: () => void;
  onSync: () => void;
  onRetry: () => void;
}

/** The "Templates" card: one button per template, name + status pill(s) + category line. */
export function TemplateList({ items, loading, error, selectedKey, syncing, canSync, onSelect, onNew, onSync, onRetry }: TemplateListProps) {
  return (
    <section aria-labelledby="mc-tl" className={`${CARD} ${CARD_PAD_LIST} flex flex-[1_1_380px] flex-col gap-2`} data-testid="templates-list">
      <div className="mb-1.5 flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h2 id="mc-tl" className={H2}>
            Templates
          </h2>
          <button
            type="button"
            className={`${LINK_BUTTON} inline-flex items-center gap-1 text-[12px] font-semibold text-[#4B5563]`}
            onClick={onSync}
            disabled={!canSync || syncing}
            data-testid="templates-sync"
            title="Ask Meta for the latest status of every template"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
            {syncing ? "Checking with Meta..." : "Refresh from Meta"}
          </button>
        </div>
        <button type="button" className={BTN_PRIMARY_SMALL} onClick={onNew} data-testid="templates-new">
          New template
        </button>
      </div>

      {loading ? (
        <p className={NOTE_BOX} role="status" data-testid="templates-loading">
          Loading templates...
        </p>
      ) : null}
      {error ? (
        <div className="rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px]" role="alert" data-testid="templates-error">
          {error}{" "}
          <button type="button" className={LINK_BUTTON} onClick={onRetry} data-testid="templates-retry">
            Try again
          </button>
        </div>
      ) : null}
      {!loading && !error && items.length === 0 ? (
        <p className={NOTE_BOX} data-testid="templates-empty">
          No templates yet. Press New template to write your first one.
        </p>
      ) : null}

      {items.map((item) => {
        const row = listRowModel(item);
        return (
          <div key={row.key} data-testid={`template-row-${row.key}`}>
            <ListButton selected={row.key === selectedKey} onClick={() => onSelect(row.key)}>
              <span className="flex w-full items-center justify-between gap-2">
                <b className={`${MONO} text-[13px] font-semibold`} data-testid="template-row-name">
                  {row.name}
                </b>
                <span className="flex flex-wrap justify-end gap-1">
                  {row.pills.map((pill) => (
                    <StatusPill key={pill} status={pill} />
                  ))}
                </span>
              </span>
              <span className="text-left text-[12px] text-[#4B5563]" data-testid="template-row-sub">
                {row.sub}
              </span>
            </ListButton>
          </div>
        );
      })}

      <p className="m-0 mt-2 text-[12px] leading-normal text-[#4B5563]">
        Meta checks every template before you can use it. Utility messages (reminders, updates) are usually approved within minutes. Marketing messages can
        take up to 24 hours.
      </p>
    </section>
  );
}
