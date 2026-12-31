import type { AutoMessageItem, AutoMessageKey } from "../../types";
import { cn } from "@/lib/utils";
import { NOTE_COLOR, channelLabel, stateNote, switchLabel, switchView, thisMonthText, timingText } from "../../lib/auto-messages";
import { BTN_ROW, FOCUS, MONO } from "../classes";
import { Switch } from "../switch";

/** The design's six columns: Message, When it sends, Channel and template, This month, On, Edit. */
const GRID = "minmax(0, 1.6fr) minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr) 90px 60px";

interface AutomaticTableProps {
  items: AutoMessageItem[];
  channel: "whatsapp" | "sms";
  selectedKey: AutoMessageKey | null;
  /** The server's reason for refusing a switch-on, per message. */
  rowErrors: Partial<Record<AutoMessageKey, string>>;
  busyKey: AutoMessageKey | null;
  onSwitch: (key: AutoMessageKey, on: boolean) => void;
  onEdit: (key: AutoMessageKey, opener: HTMLButtonElement) => void;
}

export function AutomaticTable({ items, channel, selectedKey, rowErrors, busyKey, onSwitch, onEdit }: AutomaticTableProps) {
  return (
    <div className="mt-3.5 overflow-x-auto" data-testid="auto-table-scroll">
      <div role="table" aria-label="Automatic messages" className="min-w-[860px]" data-testid="auto-table">
        <div role="row" className="grid gap-2.5 px-2 py-1.5 text-[12px] text-[#4B5563]" style={{ gridTemplateColumns: GRID }}>
          <span role="columnheader">Message</span>
          <span role="columnheader">When it sends</span>
          <span role="columnheader">Channel and template</span>
          <span role="columnheader">This month</span>
          <span role="columnheader">On</span>
          <span role="columnheader">
            <span className="sr-only">Edit</span>
          </span>
        </div>
        {items.map((item) => {
          const note = stateNote(item);
          const sw = switchView(item, channel);
          const selected = item.key === selectedKey;
          const error = rowErrors[item.key];
          return (
            <div
              key={item.key}
              role="row"
              data-testid={`auto-row-${item.key}`}
              data-selected={selected}
              className={cn("grid items-center gap-2.5 rounded-[12px] border-t border-[#F1F4F8] px-2 py-3", selected && "bg-[#FFFBEB]")}
              style={{ gridTemplateColumns: GRID }}
            >
              <span role="cell">
                <b className="font-semibold" data-testid={`auto-name-${item.key}`}>{item.name}</b>
                <span className="block text-[12px]" style={{ color: NOTE_COLOR[note.tone] }} data-testid={`auto-note-${item.key}`} data-tone={note.tone}>
                  {note.text}
                </span>
                {sw.kind === "switch" && sw.disabled && sw.reason ? (
                  <span className="block text-[12px] text-[#4B5563]" data-testid={`auto-held-${item.key}`}>
                    Can't switch on: {sw.reason}
                  </span>
                ) : null}
                {error ? (
                  <span className="mt-0.5 block text-[12px] font-semibold text-[#B91C1C]" role="alert" data-testid={`auto-row-error-${item.key}`}>
                    {error}
                  </span>
                ) : null}
              </span>
              <span role="cell" className="text-[13px]" data-testid={`auto-when-${item.key}`}>
                {timingText(item.timing)}
              </span>
              <span role="cell" className="text-[13px]" data-testid={`auto-channel-${item.key}`}>
                {channelLabel(item.channel)}
                {item.channel === "whatsapp" && item.template ? (
                  <span className={cn("block text-[12px] text-[#4B5563]", MONO)} data-testid={`auto-template-${item.key}`}>
                    {item.template.name}
                  </span>
                ) : null}
              </span>
              <span role="cell" className="text-[13px]" data-testid={`auto-sent-${item.key}`}>
                {thisMonthText(item.sentThisMonth)}
              </span>
              <span role="cell">
                {sw.kind === "locked" ? (
                  <span className="text-[12px] font-semibold text-[#4B5563]" data-testid={`auto-always-on-${item.key}`}>
                    Always on
                  </span>
                ) : sw.kind === "unavailable" ? (
                  <span className="text-[12px] text-[#4B5563]" data-testid={`auto-unavailable-${item.key}`}>
                    {sw.text}
                  </span>
                ) : (
                  <span
                    className={cn("inline-flex", busyKey === item.key && "pointer-events-none opacity-70")}
                    data-testid={`auto-switch-${item.key}`}
                    data-checked={sw.checked}
                    data-disabled={sw.disabled}
                  >
                    <Switch
                      checked={sw.checked}
                      onChange={(next) => onSwitch(item.key, next)}
                      label={switchLabel(item)}
                      disabled={sw.disabled}
                      disabledReason={sw.reason}
                    />
                  </span>
                )}
              </span>
              <span role="cell">
                <button
                  type="button"
                  className={cn(BTN_ROW, FOCUS)}
                  aria-label={`Edit ${item.name}`}
                  onClick={(event) => onEdit(item.key, event.currentTarget)}
                  data-testid={`button-edit-${item.key}`}
                >
                  Edit
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
