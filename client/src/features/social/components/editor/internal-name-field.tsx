import { Tag } from "lucide-react";
import { Input } from "@/components/ui/input";

interface InternalNameFieldProps {
  value: string;
  onChange: (value: string) => void;
}

export const INTERNAL_NAME_MAX = 200;

/** Staff-only name of a general post. It labels the card and is never part of the post text. */
export function InternalNameField({ value, onChange }: InternalNameFieldProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor="input-internal-name" className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        <Tag className="h-3.5 w-3.5" />
        Internal name
        <span className="font-normal text-slate-400">Optional. Only your team sees it; it is never posted.</span>
      </label>
      <Input
        id="input-internal-name"
        value={value}
        maxLength={INTERNAL_NAME_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Spring offers reminder"
        className="h-9 rounded-xl border-slate-200 bg-white text-[13px] shadow-sm"
        data-testid="input-internal-name"
      />
    </div>
  );
}
