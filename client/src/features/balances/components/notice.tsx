import { cn } from "@/lib/utils";
import type { OutcomeTone } from "../lib/labels";
import { FOCUS } from "./classes";

export interface NoticeModel {
  tone: OutcomeTone;
  text: string;
  /** Extra lines (a bulk send lists who did not get it). */
  more?: string[];
  fallback?: { waLink: string; text: string } | null;
}

const TONE: Record<OutcomeTone, string> = {
  success: "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]",
  warning: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
  error: "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]",
};

/** The green (or amber, red) status bar under the tiles. A fallback carries the wa.me link to send by hand. */
export function Notice({ notice, testId }: { notice: NoticeModel; testId: string }) {
  return (
    <div role="status" className={cn("rounded-[12px] border px-4 py-3 font-semibold", TONE[notice.tone])} data-testid={testId} data-tone={notice.tone}>
      <p>{notice.text}</p>
      {notice.more?.map((line) => (
        <p key={line} className="mt-1">
          {line}
        </p>
      ))}
      {notice.fallback ? (
        <a
          href={notice.fallback.waLink}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("mt-2 inline-flex min-h-[38px] items-center rounded-[10px] bg-[#047857] px-3 text-[13px] font-semibold text-white no-underline", FOCUS)}
          data-testid={`${testId}-wa-link`}
        >
          Open WhatsApp with the message
        </a>
      ) : null}
    </div>
  );
}
