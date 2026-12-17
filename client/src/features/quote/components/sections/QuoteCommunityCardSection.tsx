import { LayoutList } from "lucide-react";
import { FormSection } from "@/components/shared/form-shell";
import { Input } from "@/components/ui/input";
import { fmInputClass, fmLabelClass } from "@/features/quote/components/fm-classes";
import { COMMUNITY_CAPTION_MAX, COMMUNITY_HOOK_MAX, COMMUNITY_HOOK_SUGGESTIONS, COMMUNITY_WHO_FOR_OPTIONS } from "@/features/quote/lib/form-variant";
import { formSectionDomId } from "@/features/quote/lib/quote-section-ids";
import type { CommunityCardValue } from "@/features/quote/types";
import { cn } from "@/lib/utils";

export interface QuoteCommunityCardSectionProps {
  value: CommunityCardValue;
  onChange: (next: CommunityCardValue) => void;
}

const HOOK_LIST_ID = "community-hook-suggestions";

/** Deal finder form only: the hook, caption and "Who it's for" shown on the Community posts card. All optional. */
export function QuoteCommunityCardSection({ value, onChange }: QuoteCommunityCardSectionProps) {
  return (
    <FormSection id={formSectionDomId("community-card")} title="Community card" icon={<LayoutList size={16} color="#D97706" aria-hidden="true" />} data-testid="drawer-section-community-card">
      <div className="fm-grid fm-g2">
        <div className="space-y-0">
          <label htmlFor="input-community-hook" className={fmLabelClass}>Hook</label>
          <Input
            id="input-community-hook"
            list={HOOK_LIST_ID}
            value={value.hook}
            maxLength={COMMUNITY_HOOK_MAX}
            placeholder="e.g. Price drop"
            className={fmInputClass}
            onChange={(e) => onChange({ ...value, hook: e.target.value })}
            data-testid="input-community-hook"
          />
          <datalist id={HOOK_LIST_ID}>
            {COMMUNITY_HOOK_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div className="space-y-0">
          <label htmlFor="select-community-who-for" className={fmLabelClass}>Who it’s for</label>
          <select
            id="select-community-who-for"
            value={value.whoFor}
            onChange={(e) => onChange({ ...value, whoFor: e.target.value })}
            className={cn(fmInputClass, "w-full")}
            data-testid="select-community-who-for"
          >
            <option value="">Not set</option>
            {COMMUNITY_WHO_FOR_OPTIONS.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </div>
        <div className="fm-span2 space-y-0">
          <label htmlFor="textarea-community-caption" className={fmLabelClass}>Caption</label>
          <textarea
            id="textarea-community-caption"
            value={value.caption}
            maxLength={COMMUNITY_CAPTION_MAX}
            rows={3}
            placeholder="A line or two that sells the deal"
            className={cn(fmInputClass, "h-auto w-full resize-y py-2.5")}
            onChange={(e) => onChange({ ...value, caption: e.target.value })}
            data-testid="textarea-community-caption"
          />
          <div className="mt-1 text-right text-[11px] text-[#6B7686]">{value.caption.length}/{COMMUNITY_CAPTION_MAX}</div>
        </div>
      </div>
    </FormSection>
  );
}
