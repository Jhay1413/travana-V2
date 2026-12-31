import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useSetMemberSells } from "@/features/team";
import { requestErrorMessage } from "@/lib/request-error";
import { onboardingKeys } from "../api/use-onboarding-queries";
import { useOnboarding } from "../state/onboarding-context";
import { SELLS_SLOT, SellsCheckbox } from "./also-sells";
import { ERROR_TEXT } from "./styles";

interface OwnerRowProps {
  name: string;
  email: string;
  /** Flex weight of the columns the locked box spans. */
  flex: number;
}

/**
 * The signed-in owner, shown first and locked. Never sent as an invite. Their "I also sell" tick is saved at once
 * (the same endpoint as Teams & Roles) and always shows what the server has, so a failed save rolls back.
 */
export function OwnerRow({ name, email, flex }: OwnerRowProps) {
  const { server, userId } = useOnboarding();
  const qc = useQueryClient();
  const setSells = useSetMemberSells();
  const [error, setError] = useState<string | null>(null);
  // Held until the onboarding state has been re-read, so the box never flickers back.
  const [saving, setSaving] = useState<{ sells: boolean } | null>(null);

  const { id: ownerId, sells, shopName } = server.owner;
  const checked = saving ? saving.sells : sells;
  const multi = server.businessType === "multi";

  async function onChange(next: boolean) {
    setError(null);
    setSaving({ sells: next });
    try {
      await setSells.mutateAsync({ userId: ownerId, sells: next, self: ownerId === userId });
    } catch (err) {
      setError(requestErrorMessage(err, "We couldn't save that. Try again."));
    }
    try {
      await qc.invalidateQueries({ queryKey: onboardingKeys.state() });
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mb-2.5">
      <div className="flex items-center gap-3" data-testid="owner-row">
        <span className="w-5 flex-none" />
        <div
          className="flex h-10 min-w-0 items-center gap-2 rounded-[10px] border border-social-border bg-social-page px-3 text-[13px] text-social-muted"
          style={{ flex }}
        >
          <span className="truncate font-semibold text-foreground">{name || "You"}</span>
          <span className="truncate">{email}</span>
          <span className="ml-auto flex-none rounded-full bg-social-navy px-2.5 py-0.5 text-[11px] font-semibold text-white">
            You · Owner/Admin
          </span>
        </div>
        <div className={SELLS_SLOT}>
          <SellsCheckbox
            text="I also sell"
            ariaLabel="I also sell"
            testId="check-owner-sells"
            checked={checked}
            disabled={saving !== null}
            onChange={(next) => void onChange(next)}
          />
          {saving && <Loader2 className="size-3.5 flex-none animate-spin text-social-muted" aria-hidden />}
        </div>
      </div>
      {multi && checked && shopName && (
        <p className="mb-0 ml-8 mt-1 text-[12px] text-social-muted" data-testid="owner-sells-shop">
          Your targets will be under {shopName}.
        </p>
      )}
      {error && (
        <p role="alert" className={`${ERROR_TEXT} mb-0 ml-8 mt-1`}>
          {error}
        </p>
      )}
    </div>
  );
}
