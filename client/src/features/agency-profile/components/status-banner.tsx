import type { StatusMessage } from "../types";

export function StatusBanner({ status }: { status: StatusMessage }) {
  const tone =
    status.kind === "warn" ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]" : "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]";
  return (
    <div role="status" className={`rounded-xl border px-4 py-3 font-semibold ${tone}`} data-testid="profile-status">
      {status.text}
    </div>
  );
}
