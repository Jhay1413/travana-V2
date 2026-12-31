import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { PlanCatalogueEntry } from "@shared/billing/plan.contract";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCreatePlan, useUpdatePlan } from "../../api/use-platform-admin-plans";
import {
  buildCreateInput,
  buildUpdateInput,
  emptyPlanForm,
  planToForm,
  withMonthly,
  withYearly,
  type PlanFormState,
} from "../../lib/plan-form";

interface Props {
  /** null = create a new plan; a plan = edit it. */
  plan: PlanCatalogueEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function PlanFormDialog({ plan, open, onOpenChange }: Props) {
  const [form, setForm] = useState<PlanFormState>(emptyPlanForm());
  const [error, setError] = useState<string | null>(null);
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (!open) return;
    setForm(plan ? planToForm(plan) : emptyPlanForm());
    setError(null);
  }, [open, plan]);

  const set = (patch: Partial<PlanFormState>) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setError(null);
    try {
      if (plan) {
        const built = buildUpdateInput(form);
        if (!built.ok) return setError(built.error);
        await update.mutateAsync({ code: plan.code, input: built.input });
      } else {
        const built = buildCreateInput(form);
        if (!built.ok) return setError(built.error);
        await create.mutateAsync(built.input);
      }
      onOpenChange(false);
    } catch (err) {
      setError((err as Error)?.message ?? "Could not save the plan");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="dialog-plan-form">
        <DialogHeader>
          <DialogTitle>{plan ? `Edit plan: ${plan.name}` : "New plan"}</DialogTitle>
          <DialogDescription>
            Prices are in pounds. Agencies already on a plan keep it when you change it. Changes are recorded in the audit log.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <Input value={form.name} onChange={(e) => set({ name: e.target.value })} data-testid="input-plan-name" />
          </Field>
          <Field label="Code" hint={plan ? "The code cannot be changed." : "Lowercase letters, numbers and hyphens. Cannot be changed later."}>
            <Input
              value={form.code}
              onChange={(e) => set({ code: e.target.value })}
              disabled={plan !== null}
              placeholder="e.g. team"
              data-testid="input-plan-code"
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Tagline" hint="One line shown on the agency's plan card.">
              <Input value={form.tagline} onChange={(e) => set({ tagline: e.target.value })} data-testid="input-plan-tagline" />
            </Field>
          </div>
          <Field label="Monthly price (£)">
            <Input
              inputMode="decimal"
              value={form.monthly}
              onChange={(e) => setForm((f) => withMonthly(f, e.target.value))}
              data-testid="input-plan-monthly"
            />
          </Field>
          <Field label="Yearly price (£)" hint="Starts at 10 times monthly. Edit it, or clear it for no yearly option.">
            <Input
              inputMode="decimal"
              value={form.yearly}
              onChange={(e) => setForm((f) => withYearly(f, e.target.value))}
              data-testid="input-plan-yearly"
            />
          </Field>
          <Field label="Seat limit" hint="Blank = unlimited.">
            <Input inputMode="numeric" value={form.seatLimit} onChange={(e) => set({ seatLimit: e.target.value })} data-testid="input-plan-seats" />
          </Field>
          <Field label="Branch limit" hint="Blank = unlimited.">
            <Input inputMode="numeric" value={form.branchLimit} onChange={(e) => set({ branchLimit: e.target.value })} data-testid="input-plan-branches" />
          </Field>
          <Field label="WhatsApp messages / month" hint="Blank = not set.">
            <Input inputMode="numeric" value={form.whatsappMonthly} onChange={(e) => set({ whatsappMonthly: e.target.value })} data-testid="input-plan-whatsapp" />
          </Field>
          <Field label="Texts / month" hint="Blank = not set.">
            <Input inputMode="numeric" value={form.smsMonthly} onChange={(e) => set({ smsMonthly: e.target.value })} data-testid="input-plan-sms" />
          </Field>
          <Field label="Social posts / month" hint="Blank = not set.">
            <Input inputMode="numeric" value={form.socialMonthly} onChange={(e) => set({ socialMonthly: e.target.value })} data-testid="input-plan-social" />
          </Field>
          <Field label="Deal scrapes / month" hint="Blank = not set.">
            <Input inputMode="numeric" value={form.scrapeMonthly} onChange={(e) => set({ scrapeMonthly: e.target.value })} data-testid="input-plan-scrape" />
          </Field>
          <Field label="iSell checks per day" hint="Blank = 500.">
            <Input inputMode="numeric" value={form.isellDaily} onChange={(e) => set({ isellDaily: e.target.value })} data-testid="input-plan-isell-daily" />
          </Field>
          <Field label="Price per extra: WhatsApp message (pence)" hint="Estimate shown to agencies on Monthly usage; not billed. Blank = not set.">
            <Input inputMode="numeric" value={form.whatsappPence} onChange={(e) => set({ whatsappPence: e.target.value })} data-testid="input-plan-price-whatsapp" />
          </Field>
          <Field label="Price per extra: Text message (pence)" hint="Estimate shown to agencies on Monthly usage; not billed. Blank = not set.">
            <Input inputMode="numeric" value={form.smsPence} onChange={(e) => set({ smsPence: e.target.value })} data-testid="input-plan-price-sms" />
          </Field>
          <Field label="Price per extra: Social post (pence)" hint="Estimate shown to agencies on Monthly usage; not billed. Blank = not set.">
            <Input inputMode="numeric" value={form.socialPence} onChange={(e) => set({ socialPence: e.target.value })} data-testid="input-plan-price-social" />
          </Field>
          <Field label="Price per extra: Deal scrape (pence)" hint="Estimate shown to agencies on Monthly usage; not billed. Blank = not set.">
            <Input inputMode="numeric" value={form.scrapePence} onChange={(e) => set({ scrapePence: e.target.value })} data-testid="input-plan-price-scrape" />
          </Field>
          <Field label="Sort order" hint="Lower numbers come first.">
            <Input inputMode="numeric" value={form.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} data-testid="input-plan-sort" />
          </Field>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={form.isellCheck}
              onChange={(e) => set({ isellCheck: e.target.checked })}
              data-testid="checkbox-plan-isell"
            />
            iSell booking check
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={form.isPublic}
              onChange={(e) => set({ isPublic: e.target.checked })}
              data-testid="checkbox-plan-public"
            />
            Public (agencies can choose it)
          </label>
        </div>

        {error && (
          <div className="text-sm text-red-600" role="alert" data-testid="text-plan-error">
            {error}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving} data-testid="button-plan-save">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
