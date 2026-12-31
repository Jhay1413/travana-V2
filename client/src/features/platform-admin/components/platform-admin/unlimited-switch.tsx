import { Switch } from "@/components/ui/switch";
import { requestErrorMessage } from "@/lib/request-error";
import { useAdminUnlimited, useUpdateAdminUnlimited } from "../../api/use-platform-admin-unlimited";
import type { UnlimitedFlags } from "../../api/platform-admin.api";

interface UnlimitedSwitchProps {
  orgId: string;
  kind: keyof UnlimitedFlags;
  label: string;
  hint?: string;
}

/** Super Admin: one "Unlimited" switch of an agency. Saves at once; recorded in the audit log. */
export function UnlimitedSwitch({ orgId, kind, label, hint }: UnlimitedSwitchProps) {
  const flags = useAdminUnlimited(orgId);
  const update = useUpdateAdminUnlimited(orgId);
  const id = `unlimited-${kind}`;
  return (
    <div className="mt-3">
      <div className="flex items-center gap-2">
        <Switch
          id={id}
          checked={flags.data?.[kind] ?? false}
          disabled={!flags.data || update.isPending}
          onCheckedChange={(checked) => update.mutate({ [kind]: checked })}
          data-testid={`switch-unlimited-${kind}`}
        />
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
      </div>
      {hint ? <p className="m-0 mt-1 text-xs text-black/60 dark:text-white/60">{hint}</p> : null}
      {flags.isError || update.isError ? (
        <p role="alert" className="m-0 mt-1 text-xs text-red-600">
          {requestErrorMessage(update.error ?? flags.error, "The switch couldn't be saved. Please try again.")}
        </p>
      ) : null}
    </div>
  );
}
