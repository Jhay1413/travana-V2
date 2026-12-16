import { MapPin, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMMUNITY_ADDED_OPTIONS } from "../lib/community-filters";
import type { CommunityAddedFilter } from "../types";

interface CommunityToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  destination: string;
  onDestinationChange: (value: string) => void;
  added: CommunityAddedFilter;
  onAddedChange: (value: CommunityAddedFilter) => void;
}

const BOX = "flex h-10 max-w-full items-center gap-2 rounded-[10px] border border-social-border bg-card px-3 text-[13px]";
const INPUT = "min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-[#8A94A6]";

/** Search, destination and the Not added / Added / All chips. */
export function CommunityToolbar(props: CommunityToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className={cn(BOX, "w-[300px]")}>
        <Search className="h-4 w-4 shrink-0 text-[#8A94A6]" />
        <input
          type="search"
          value={props.search}
          onChange={(e) => props.onSearchChange(e.target.value)}
          placeholder="Search title, hotel, destination"
          aria-label="Search community posts"
          className={INPUT}
          data-testid="input-search-community-posts"
        />
      </label>

      <label className={cn(BOX, "w-[200px]")}>
        <MapPin className="h-4 w-4 shrink-0 text-[#8A94A6]" />
        <input
          type="search"
          value={props.destination}
          onChange={(e) => props.onDestinationChange(e.target.value)}
          placeholder="Destination"
          aria-label="Filter by destination"
          className={INPUT}
          data-testid="input-community-destination"
        />
      </label>

      <span className="flex-1" />

      <div className="flex gap-2" role="group" aria-label="Filter by added">
        {COMMUNITY_ADDED_OPTIONS.map((option) => {
          const active = option.value === props.added;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => props.onAddedChange(option.value)}
              className={cn(
                "whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition-colors",
                active
                  ? "border-[#1F2937] bg-[#1F2937] text-white dark:border-foreground dark:bg-foreground dark:text-background"
                  : "border-social-border bg-card text-social-muted hover:bg-social-page",
              )}
              data-testid={`chip-community-added-${option.value}`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
