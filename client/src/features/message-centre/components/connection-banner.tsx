import { Link } from "wouter";
import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { connectionBannerModel, type BannerTone } from "../lib/connection-banner";
import type { WhatsappConnectionState, WhatsappNumber } from "../types";
import { BTN_DARK } from "./classes";

interface ConnectionBannerProps {
  /** overview.connection.state */
  state: WhatsappConnectionState;
  /** overview.connection.numbers; shown as chips when connected. */
  numbers: readonly WhatsappNumber[];
}

const BOX: Record<BannerTone, string> = {
  good: "border-[#A7F3D0] bg-[#ECFDF5]",
  bad: "border-[#FECACA] bg-[#FEF2F2]",
  warn: "border-[#FDE68A] bg-[#FFFBEB]",
  neutral: "border-[#E3E8EF] bg-[#F8FAFC]",
};
const ICON: Record<BannerTone, string> = {
  good: "text-[#047857]",
  bad: "text-[#B91C1C]",
  warn: "text-[#B45309]",
  neutral: "text-[#4B5563]",
};

/** The WhatsApp connection strip at the top of the templates tab. */
export function ConnectionBanner({ state, numbers }: ConnectionBannerProps) {
  const model = connectionBannerModel(state, numbers);
  return (
    <section
      aria-labelledby="mc-connection-title"
      className={cn("flex flex-wrap items-center gap-4 rounded-[20px] border px-5 py-[18px]", BOX[model.tone])}
      data-testid={`connection-banner-${state}`}
    >
      <span aria-hidden="true" className={cn("grid h-11 w-11 flex-none place-items-center rounded-[12px] bg-white", ICON[model.tone])}>
        <ShieldCheck className="h-[22px] w-[22px]" />
      </span>
      <div className="min-w-0 flex-[1_1_360px]">
        <h2 id="mc-connection-title" className="m-0 text-[16px] font-semibold">
          {model.title}
        </h2>
        <div className="mt-0.5 text-[13px] leading-normal text-[#374151]">{model.text}</div>
        {model.chips.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {model.chips.map((chip) => (
              <span key={chip} className="rounded-full border border-[#A7F3D0] bg-white px-2.5 py-1 text-[12px] font-semibold">
                {chip}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {model.action ? (
        <Link href={model.action.href} className={BTN_DARK}>
          {model.action.label}
        </Link>
      ) : null}
    </section>
  );
}
