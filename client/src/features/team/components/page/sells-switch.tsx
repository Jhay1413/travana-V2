import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useSetMemberSells } from "../../api/use-team-mutations";
import { teamErrorMessage } from "../../lib/error-message";
import type { SellsControl } from "../../lib/member-status";

interface SellsSwitchProps {
  userId: string;
  name: string;
  self: boolean;
  control: SellsControl;
  /** A Save in the panel is running. */
  disabled: boolean;
}

/** Saves as soon as it is flipped; it is not part of the panel's "Save changes" draft. */
export function SellsSwitch({ userId, name, self, control, disabled }: SellsSwitchProps) {
  const { toast } = useToast();
  const setSells = useSetMemberSells();

  const onChange = (sells: boolean) =>
    setSells.mutate(
      { userId, sells, self },
      {
        onSuccess: () => toast({ title: "Saved", description: sells ? `${name} now also sells.` : `${name} no longer sells.` }),
        onError: (err: unknown) =>
          toast({ title: "Couldn't save that", description: teamErrorMessage(err, "Something went wrong"), variant: "destructive" }),
      },
    );

  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#E3E8EF] px-3.5 py-3">
      <div className="min-w-0">
        <label htmlFor="manage-sells" className="text-[13px] font-semibold">
          Also sells (Agent)
        </label>
        <p className="m-0 text-[12px] text-[#4B5563]" data-testid="manage-sells-help">
          {control.lockedReason ?? "Adds the Agent role so they can take bookings too. Their main role stays."}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {setSells.isPending && <Loader2 className="h-4 w-4 animate-spin text-[#4B5563]" />}
        <Switch
          id="manage-sells"
          checked={setSells.isPending ? setSells.variables.sells : control.checked}
          onCheckedChange={onChange}
          disabled={disabled || setSells.isPending || control.lockedReason !== null}
          data-testid="manage-sells"
        />
      </div>
    </div>
  );
}
