import { Info } from "lucide-react";
import { dealBookingBannerText, type DealBooking } from "@/features/quote/lib/deal-booking";

/** Information banner on a quote whose deal already has a booking. Renders nothing otherwise. */
export function DealBookingBanner({ dealBooking }: { dealBooking: DealBooking | null | undefined }) {
  const text = dealBookingBannerText(dealBooking);
  if (!text) return null;
  return (
    <div
      className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-[13px] text-sky-900"
      role="status"
      data-testid="banner-deal-booking"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{text}</span>
    </div>
  );
}
