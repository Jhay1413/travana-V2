import { useState } from "react";
import { useFreeQuoteStatusCounts } from "@/features/quote/api/use-quote-queries";
import {
  CreatePostMenu,
  SchedulePostDialog,
  SocialCalendar,
  SocialPageHeader,
  SocialPostEditorDialog,
  calendarCountsLine,
  mergeStatusCounts,
  useGeneralPostStatusCounts,
  usePostEditorState,
  useScheduleDialogState,
} from "@/features/social";

export default function SocialPostsCalendarPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const { data: quoteCounts } = useFreeQuoteStatusCounts("", []);
  const { data: generalCounts } = useGeneralPostStatusCounts({});
  const counts = mergeStatusCounts(quoteCounts, generalCounts);
  const { editorProps, generate, openEditor, openNewGeneral, openGeneral } = usePostEditorState();
  const schedule = useScheduleDialogState();

  const countsLine = calendarCountsLine(counts);

  return (
    <div className="flex flex-col gap-3.5 text-[14px] leading-[1.5]">
      <SocialPageHeader view="calendar" countsLine={countsLine} onCreate={() => setCreateOpen(true)} />
      <SocialCalendar
        onOpenPost={(quote) => void openEditor(quote)}
        onScheduleDraft={(quote, dateYmd) => void openEditor(quote, { scheduleDate: dateYmd })}
        onOpenGeneral={(post) => openGeneral(post)}
        onChangeTime={(quote) => (quote.onlySocialsId ? schedule.onChangeTime(quote) : void openEditor(quote))}
      />
      <SocialPostEditorDialog {...editorProps} />
      <CreatePostMenu open={createOpen} onOpenChange={setCreateOpen} onGenerate={generate} onCreateGeneral={openNewGeneral} />
      {schedule.target && (
        <SchedulePostDialog
          quote={schedule.target.quote}
          deal={schedule.target.deal}
          mode={schedule.target.mode}
          initialDate={schedule.target.initialDate}
          open={schedule.open}
          onOpenChange={schedule.onOpenChange}
        />
      )}
    </div>
  );
}
