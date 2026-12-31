import { cn } from "@/lib/utils";
import { STAFF_GROUP_NOTE, STAFF_GROUP_TITLE, STAFF_WHEN_TEXT } from "../../lib/auto-messages";
import type { AutoMessageItem, AutoMessageKey } from "../../types";
import { BTN_ROW, FOCUS, H2, MONO, SUBTITLE } from "../classes";

/** Name, when it goes, WhatsApp template, Edit. No timing and no on/off switch: staff press a button on Balances. */
const GRID = "minmax(0, 1.6fr) minmax(0, 1.6fr) minmax(0, 1fr) 60px";

interface StaffSentTableProps {
  items: AutoMessageItem[];
  selectedKey: AutoMessageKey | null;
  onEdit: (key: AutoMessageKey, opener: HTMLButtonElement) => void;
}

/** The "Balance reminders (sent by staff)" group under the automatic table. */
export function StaffSentTable({ items, selectedKey, onEdit }: StaffSentTableProps) {
  if (items.length === 0) return null;
  return (
    <div className="mt-6" data-testid="auto-staff-group">
      <h2 className={H2} data-testid="auto-staff-title">
        {STAFF_GROUP_TITLE}
      </h2>
      <p className={SUBTITLE}>{STAFF_GROUP_NOTE}</p>
      <div className="mt-3 overflow-x-auto">
        <div role="table" aria-label={STAFF_GROUP_TITLE} className="min-w-[640px]" data-testid="auto-staff-table">
          <div role="row" className="grid gap-2.5 px-2 py-1.5 text-[12px] text-[#4B5563]" style={{ gridTemplateColumns: GRID }}>
            <span role="columnheader">Message</span>
            <span role="columnheader">When it sends</span>
            <span role="columnheader">WhatsApp template</span>
            <span role="columnheader">
              <span className="sr-only">Edit</span>
            </span>
          </div>
          {items.map((item) => (
            <div
              key={item.key}
              role="row"
              data-testid={`auto-row-${item.key}`}
              data-selected={item.key === selectedKey}
              className={cn("grid items-center gap-2.5 rounded-[12px] border-t border-[#F1F4F8] px-2 py-3", item.key === selectedKey && "bg-[#FFFBEB]")}
              style={{ gridTemplateColumns: GRID }}
            >
              <span role="cell">
                <b className="font-semibold" data-testid={`auto-name-${item.key}`}>
                  {item.name}
                </b>
              </span>
              <span role="cell" className="text-[13px]" data-testid={`auto-when-${item.key}`}>
                {STAFF_WHEN_TEXT[item.key] ?? "When staff send it"}
              </span>
              <span role="cell" className="text-[13px]" data-testid={`auto-template-cell-${item.key}`}>
                {item.template ? <span className={cn("block text-[12px]", MONO)}>{item.template.name}</span> : <span className="text-[#4B5563]">None (optional)</span>}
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
          ))}
        </div>
      </div>
    </div>
  );
}
