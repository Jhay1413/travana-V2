import { useState } from "react";
import { CommunityGrid } from "./community-grid";

/** Community Posts board: title and deal count, then the toolbar and grid. */
export function CommunityPage() {
  const [countsLine, setCountsLine] = useState("");

  return (
    <div className="flex flex-col gap-3.5 text-[14px] leading-[1.5]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="text-[24px] font-semibold leading-[1.2]" data-testid="text-community-title">
            Community Posts
          </h1>
          <p className="mt-0.5 min-h-4 text-[12px] text-social-muted" data-testid="text-community-counts">
            {countsLine}
          </p>
        </div>
      </div>
      <CommunityGrid onCountsChange={setCountsLine} />
    </div>
  );
}
