import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import type { PlanCatalogueEntry } from "@shared/billing/plan.contract";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAdminPlans, useArchivePlan, useStripeStatus, useSyncPlanToStripe } from "../../api/use-platform-admin-plans";
import { formatPlanPrice } from "../../lib/plan-form";
import { PlanFormDialog } from "./plan-form-dialog";

function limitText(limit: number | null): string {
  return limit === null ? "Unlimited" : String(limit);
}

function allowanceText(n: number | undefined): string {
  return n === undefined ? "-" : n.toLocaleString("en-GB");
}

export function PlansPage() {
  const { data: plans, isLoading, isError } = useAdminPlans();
  const archive = useArchivePlan();
  const sync = useSyncPlanToStripe();
  const { data: stripeStatus } = useStripeStatus();
  const stripeConfigured = stripeStatus?.configured === true;
  const [syncingCode, setSyncingCode] = useState<string | null>(null);
  const { toast } = useToast();

  const syncToStripe = async (plan: PlanCatalogueEntry) => {
    setSyncingCode(plan.code);
    try {
      await sync.mutateAsync(plan.code);
      toast({ title: "Synced to Stripe", description: `${plan.name} now has its product and prices in Stripe.` });
    } catch (err) {
      toast({ title: "Could not sync to Stripe", description: (err as Error)?.message ?? "Something went wrong", variant: "destructive" });
    } finally {
      setSyncingCode(null);
    }
  };
  const [editing, setEditing] = useState<PlanCatalogueEntry | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [archiving, setArchiving] = useState<PlanCatalogueEntry | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (plan: PlanCatalogueEntry) => {
    setEditing(plan);
    setFormOpen(true);
  };

  const confirmArchive = async () => {
    if (!archiving) return;
    try {
      await archive.mutateAsync(archiving.code);
      toast({ title: "Plan archived", description: `${archiving.name} is hidden from agencies.` });
    } catch (err) {
      toast({ title: "Could not archive", description: (err as Error)?.message ?? "Something went wrong", variant: "destructive" });
    } finally {
      setArchiving(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-4 p-4 md:p-6" data-testid="page-admin-plans">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Plans</h1>
          <p className="mb-0 mt-1 text-sm text-muted-foreground">
            The plans agencies can choose from. Archived plans are hidden but agencies already on them keep them.
          </p>
        </div>
        <Button onClick={openCreate} data-testid="button-plan-new">
          <Plus className="mr-1 h-4 w-4" /> New plan
        </Button>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="state-plans-loading">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading plans
        </div>
      )}
      {isError && <div className="text-sm text-red-600">Could not load the plans.</div>}

      {plans && (
        <div className="overflow-x-auto rounded-xl border bg-white dark:bg-transparent">
          <table className="w-full text-sm" data-testid="table-plans">
            <thead>
              <tr className="bg-black/[0.03] text-left text-xs uppercase tracking-wide text-muted-foreground dark:bg-white/[0.04]">
                <th className="px-4 py-2.5">Plan</th>
                <th className="px-4 py-2.5 text-right">Monthly</th>
                <th className="px-4 py-2.5 text-right">Yearly</th>
                <th className="px-4 py-2.5 text-right">Seats</th>
                <th className="px-4 py-2.5 text-right">Branches</th>
                <th className="px-4 py-2.5 text-right">WhatsApp</th>
                <th className="px-4 py-2.5 text-right">Texts</th>
                <th className="px-4 py-2.5 text-right">Social</th>
                <th className="px-4 py-2.5 text-right">Scrapes</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Stripe</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.code} className="border-t" data-testid={`row-plan-${p.code}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {p.code}
                      {p.tagline ? ` · ${p.tagline}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums" data-testid={`cell-plan-monthly-${p.code}`}>{formatPlanPrice(p.priceCents)}</td>
                  <td className="px-4 py-3 text-right tabular-nums" data-testid={`cell-plan-yearly-${p.code}`}>{formatPlanPrice(p.priceCentsYearly)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{limitText(p.seatLimit)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{limitText(p.branchLimit)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{allowanceText(p.allowances.whatsappMonthly)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{allowanceText(p.allowances.smsMonthly)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{allowanceText(p.allowances.socialMonthly)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{allowanceText(p.allowances.scrapeMonthly)}</td>
                  <td className="px-4 py-3" data-testid={`cell-plan-status-${p.code}`}>
                    {!p.isActive ? "Archived" : p.isPublic ? "Public" : "Private"}
                  </td>
                  <td className="px-4 py-3" data-testid={`cell-plan-stripe-${p.code}`}>
                    {p.stripeProductId ? (
                      <div className="text-xs">
                        <div className="font-medium text-emerald-700">Synced</div>
                        <div className="text-muted-foreground" title={`Product ${p.stripeProductId}`}>
                          Monthly {p.stripePriceMonthlyId ?? "-"}
                        </div>
                        <div className="text-muted-foreground">Yearly {p.stripePriceYearlyId ?? "-"}</div>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Not synced</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!stripeConfigured || syncingCode === p.code}
                        title={stripeConfigured ? undefined : "Stripe is not set up on this server yet (no STRIPE_SECRET_KEY)."}
                        onClick={() => syncToStripe(p)}
                        data-testid={`button-plan-sync-${p.code}`}
                      >
                        {syncingCode === p.code ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                        Sync to Stripe
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEdit(p)} data-testid={`button-plan-edit-${p.code}`}>
                        Edit
                      </Button>
                      {p.isActive && (
                        <Button size="sm" variant="ghost" onClick={() => setArchiving(p)} data-testid={`button-plan-archive-${p.code}`}>
                          Archive
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PlanFormDialog plan={editing} open={formOpen} onOpenChange={setFormOpen} />

      <AlertDialog open={archiving !== null} onOpenChange={(o) => !o && setArchiving(null)}>
        <AlertDialogContent data-testid="dialog-plan-archive">
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {archiving?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Agencies will no longer see this plan and it cannot be assigned to anyone. Agencies already on it keep it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmArchive} data-testid="button-plan-archive-confirm">
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
