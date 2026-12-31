import type { ProfileCompleteness } from "@shared/agency-profile/completeness";
import type { ProfileTabId } from "../types";
import { FOCUS } from "./classes";

const TABS: readonly { id: ProfileTabId; label: string }[] = [
  { id: "brand", label: "Logos and colours" },
  { id: "details", label: "Business details" },
  { id: "contact", label: "Contact and social" },
  { id: "places", label: "Shops and hours" },
  { id: "legal", label: "Legal and wording" },
];

interface ProfileTabsProps {
  active: ProfileTabId;
  tabMissing: ProfileCompleteness["tabMissing"];
  onSelect: (tab: ProfileTabId) => void;
}

export function ProfileTabs({ active, tabMissing, onSelect }: ProfileTabsProps) {
  return (
    <div role="tablist" aria-label="Sections" className="flex w-fit max-w-full flex-wrap gap-1 rounded-[14px] border border-[#E3E8EF] bg-white p-1">
      {TABS.map(({ id, label }) => {
        const on = id === active;
        const missing = id !== "places" && tabMissing[id];
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onSelect(id)}
            className={`inline-flex min-h-10 cursor-pointer items-center rounded-[10px] border-0 px-3.5 text-[13px] font-semibold ${on ? "bg-[#1F2D44] text-white" : "bg-transparent text-[#374151]"} ${FOCUS}`}
            data-testid={`profile-tab-${id}`}
          >
            {label}
            {missing ? <span aria-hidden className="ml-1.5 h-[7px] w-[7px] rounded-full bg-[#F59E0B]" data-testid={`profile-tab-dot-${id}`} /> : null}
          </button>
        );
      })}
    </div>
  );
}
