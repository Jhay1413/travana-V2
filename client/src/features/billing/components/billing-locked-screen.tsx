import { Lock } from "lucide-react";
import type { BillingLockedDetail } from "../types";
import { lockScreenCopy } from "../lib/billing-lock";

interface Props {
  lock: BillingLockedDetail;
  onOpenBilling: (path: string) => void;
  onRecheck: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}

/**
 * Full-page "Your account is locked": shown when the agency's plan is unpaid or paused. The owner gets the reason and a
 * button to Billing; everyone else is told to contact their owner and can sign out. Data is untouched either way.
 */
export function BillingLockedScreen({ lock, onOpenBilling, onRecheck, onSignOut, signingOut }: Props) {
  const copy = lockScreenCopy(lock);
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F6F8] p-6" data-testid="screen-billing-locked">
      <div className="w-full max-w-[480px] rounded-[16px] border border-[#E3E8EF] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF2F2] text-[#B91C1C]">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="m-0 text-[24px] font-semibold" data-testid="text-billing-locked-title">
          {copy.title}
        </h1>
        <p className="mb-0 mt-3 font-semibold" data-testid="text-billing-locked-reason">
          {copy.reason}
        </p>
        <p className="mb-0 mt-2 text-[#4B5563]" data-testid="text-billing-locked-next">
          {copy.next}
        </p>
        <div className="mt-6 flex flex-col gap-2">
          {copy.action ? (
            <button
              type="button"
              className="min-h-[44px] rounded-[10px] border-0 bg-[#2E3D50] px-4 font-semibold text-white"
              onClick={() => onOpenBilling(copy.action!.path)}
              data-testid="button-billing-locked-open-billing"
            >
              {copy.action.label}
            </button>
          ) : null}
          <button
            type="button"
            className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-4 font-semibold"
            onClick={onRecheck}
            data-testid="button-billing-locked-recheck"
          >
            Check again
          </button>
          <button
            type="button"
            className="min-h-[44px] rounded-[10px] border-0 bg-transparent px-4 font-semibold text-[#4B5563] disabled:opacity-60"
            onClick={onSignOut}
            disabled={signingOut}
            data-testid="button-billing-locked-sign-out"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
