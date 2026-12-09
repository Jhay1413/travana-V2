import { Link } from "wouter";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentUser } from "@/hooks/queries";
import { ALL_BRANCHES } from "../lib/branch-selection";
import { londonLongDate } from "../lib/dashboard-date";
import { greetingText } from "../lib/greeting";
import { useNow } from "../state/use-now";

interface PageHeadProps {
  showBranchSelect: boolean;
  branches: Array<{ id: string; name: string }>;
  selectedBranch: string;
  onBranchChange: (value: string) => void;
  /** Omit to hide the Export button (no organisation in context). */
  onExport?: () => void;
  exporting?: boolean;
}

export function PageHead({ showBranchSelect, branches, selectedBranch, onBranchChange, onExport, exporting }: PageHeadProps) {
  const now = useNow();
  const { data: me } = useCurrentUser();
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold leading-tight xl:text-[26px]" data-testid="text-admin-dashboard-title">
          {greetingText(now, me?.name)}
        </h1>
        <p className="mt-0.5 text-[13px] text-social-muted xl:text-[14px]" data-testid="text-admin-dashboard-subline">
          {londonLongDate(now)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {showBranchSelect && (
          <Select value={selectedBranch} onValueChange={onBranchChange}>
            <SelectTrigger
              className="h-11 w-[190px] rounded-[10px] border-social-border bg-card px-3 text-[13px] shadow-none"
              data-testid="select-admin-dashboard-branch"
              aria-label="Branch"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={ALL_BRANCHES} className="text-[13px]">
                All branches
              </SelectItem>
              {branches.map((b) => (
                <SelectItem key={b.id} value={b.id} className="text-[13px]">
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {onExport && (
          <button
            type="button"
            onClick={onExport}
            disabled={exporting}
            className="h-11 rounded-[10px] border border-social-border bg-card px-[18px] text-[13px] font-semibold disabled:opacity-60 xl:text-[14px]"
            data-testid="button-admin-export"
          >
            Export
          </button>
        )}
        <Link
          href="/pipeline"
          className="inline-flex h-11 items-center justify-center rounded-[10px] bg-social-orange px-[18px] text-[13px] font-semibold text-admin-on-accent transition hover:bg-social-orange/90 xl:text-[14px]"
          data-testid="link-admin-add-booking"
        >
          Add booking
        </Link>
      </div>
    </div>
  );
}
