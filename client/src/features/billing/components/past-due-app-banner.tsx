import { Link } from "wouter";
import { useRole } from "@/hooks/use-role";
import { useBillingStatus } from "../api/use-billing-queries";
import { BILLING_PATH } from "../lib/billing-lock";
import { showPastDueBanner } from "../lib/past-due-banner";

/**
 * Shown across the app, to the agency owner only, while Stripe is retrying a failed payment. Everyone keeps full access
 * during the retries; this is the owner's nudge to fix how they pay before the plan is put on hold.
 */
export function PastDueAppBanner() {
  const { orgRole } = useRole();
  const isOwner = orgRole === "org_admin";
  const status = useBillingStatus(isOwner);
  if (!isOwner || !showPastDueBanner(status.data)) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2 text-[#92400E]"
      data-testid="banner-app-past-due"
    >
      <span className="font-semibold">Your last Travana payment didn’t go through. We’ll try again soon.</span>
      <Link href={BILLING_PATH} className="font-semibold underline" data-testid="link-app-past-due-billing">
        Update how you pay
      </Link>
    </div>
  );
}
