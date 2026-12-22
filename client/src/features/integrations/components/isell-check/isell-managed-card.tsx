import { MANAGED_EXPLAINER, managedCardText, type OwnerIsellSettingsView } from "@/features/isell-check";
import { PAGE_CARD } from "../page-classes";

const TONE: Record<"ok" | "warn" | "bad", string> = {
  ok: "bg-[#ECFDF5] text-[#047857]",
  warn: "bg-[#FEF3C7] text-[#92400E]",
  bad: "bg-[#FEE2E2] text-[#B91C1C]",
};

/** "Managed by Travana": the owner sees how the check is going, and has nothing to set up (no token, no webhook). */
export function IsellManagedCard({ platform }: { platform: NonNullable<OwnerIsellSettingsView["platform"]> }) {
  const text = managedCardText(platform);
  return (
    <section className={`${PAGE_CARD} flex flex-[1_1_420px] flex-col gap-3 p-[22px]`} data-testid="isell-managed">
      <div>
        <h3 className="m-0 text-[15px] font-semibold">Managed by Travana</h3>
        <p className="m-0 mt-1 text-[13px] text-[#4B5563]">{MANAGED_EXPLAINER}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-3 py-1 text-[12px] font-semibold ${TONE[text.tone]}`} data-testid="isell-managed-status" data-status={platform.status}>
          {text.headline}
        </span>
      </div>
      {text.detail ? (
        <p className="m-0 text-[13px] text-[#1F2937]" data-testid="isell-managed-detail">
          {text.detail}
        </p>
      ) : null}
      <div className="flex flex-col gap-1 border-t border-[#F1F4F8] pt-3 text-[12px] text-[#4B5563]">
        <span data-testid="isell-managed-cap">{text.capLine}</span>
        <span data-testid="isell-managed-last">{text.lastCheckLine}</span>
      </div>
    </section>
  );
}
