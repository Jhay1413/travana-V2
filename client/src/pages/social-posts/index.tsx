import { useState } from "react";
import { SocialPageHeader, SocialPostsGrid } from "@/features/social";

export default function SocialPostsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [countsLine, setCountsLine] = useState("");

  return (
    <div className="flex flex-col gap-[18px] text-[14px] text-[#1F2937]">
      <SocialPageHeader view="grid" countsLine={countsLine} onCreate={() => setCreateOpen(true)} />
      <SocialPostsGrid createOpen={createOpen} onCreateOpenChange={setCreateOpen} onCountsChange={setCountsLine} />
    </div>
  );
}
