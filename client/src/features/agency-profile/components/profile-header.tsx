import type { ProfileCompleteness } from "@shared/agency-profile/completeness";
import { missingText } from "../lib/profile-view";

export function ProfileHeader({ completeness }: { completeness: ProfileCompleteness }) {
  const { pct, missing } = completeness;
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="text-[13px] text-[#4B5563]">Settings</div>
        <h1 className="m-0 mt-0.5 text-[28px] font-semibold">Business profile and branding</h1>
        <p className="m-0 mt-1 max-w-[640px] text-[#4B5563]">
          Your logos, colours and business details. They appear on quotes, invoices, emails, the Customer Hub and anything you share.
        </p>
      </div>
      <div className="flex items-center gap-3 rounded-[14px] border border-[#E3E8EF] bg-white px-3.5 py-2.5" data-testid="profile-completeness">
        <span
          aria-hidden
          className="grid h-[52px] w-[52px] flex-none place-items-center rounded-full"
          style={{ background: `conic-gradient(#F59E0B ${pct * 3.6}deg, #E3E8EF 0)` }}
        >
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-[12px] font-bold">{pct}%</span>
        </span>
        <div>
          <b className="text-[13px] font-semibold">Profile {pct}% complete</b>
          <div className="text-[12px] text-[#4B5563]">{missingText(missing)}</div>
        </div>
      </div>
    </div>
  );
}
