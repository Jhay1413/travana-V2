import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import type { BillingMode } from "@shared/billing/billing-account.contract";
import type { PlatformOrgBilling } from "@shared/billing/platform-admin-billing.contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { requestErrorMessage } from "@/lib/request-error";
import { useAdminOrgBilling, useGrantOrgCredit, useResyncOrgBilling, useSetOrgBillingMode } from "../../api/use-platform-admin-billing";
import { billingModeLabel, formatMoney, formatWhen, lockLabel, panelActions, parseCreditPounds } from "../../lib/org-billing-panel";

const CARD = "rounded-2xl border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-white/5";

function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-black/5 py-2 last:border-0 dark:border-white/10">
      <dt className="text-xs uppercase tracking-wider text-black/50 dark:text-white/50">{label}</dt>
      <dd className="m-0 text-sm font-medium" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

function IdLink({ id, url, testId }: { id: string | null; url: string | null; testId: string }) {
  if (!id) return <span>—</span>;
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-sky-700 hover:underline" data-testid={testId}>
      {id} <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  ) : (
    <span className="font-mono text-xs" data-testid={testId}>
      {id}
    </span>
  );
}

function ModeDialog({ orgId, orgName, target, onClose }: { orgId: string; orgName: string; target: BillingMode | null; onClose: () => void }) {
  const setMode = useSetOrgBillingMode(orgId);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [target]);
  if (!target) return null;
  const toStripe = target === "stripe";
  const confirm = async () => {
    setError(null);
    try {
      await setMode.mutateAsync(target);
      onClose();
    } catch (err) {
      setError(requestErrorMessage(err, "Could not change the billing mode."));
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="dialog-billing-mode">
        <DialogHeader>
          <DialogTitle>{toStripe ? "Switch to Stripe billing" : "Switch to managed by Travana"} — {orgName}</DialogTitle>
          <DialogDescription>
            {toStripe
              ? "Nothing is charged by this switch. The owner can then choose a plan on their Billing page and pays through Stripe. Their current plan stays until they do."
              : "The agency stops paying through Stripe and is never locked for payment. This is only allowed while it has no live subscription."}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <div role="alert" className="text-sm text-red-600" data-testid="text-billing-mode-error">
            {error}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={setMode.isPending}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={setMode.isPending} data-testid="button-confirm-billing-mode">
            {setMode.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {toStripe ? "Switch to Stripe" : "Switch to manual"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreditDialog({ orgId, orgName, open, onClose, onDone }: { orgId: string; orgName: string; open: boolean; onClose: () => void; onDone: (text: string) => void }) {
  const grant = useGrantOrgCredit(orgId);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount("");
    setReason("");
    setError(null);
    setRequestId(crypto.randomUUID());
  }, [open]);

  // The request id stands for ONE intended grant. Changing the amount or the reason makes it a different grant, so it gets a
  // new id; only an identical retry (same amount, same reason) keeps the id and is therefore credited once by Stripe.
  const editField = (set: (value: string) => void, value: string) => {
    set(value);
    setRequestId(crypto.randomUUID());
  };

  const submit = async () => {
    const parsed = parseCreditPounds(amount);
    if (!parsed.ok) return setError(parsed.error);
    if (reason.trim().length < 3) return setError("Give a reason (at least 3 characters).");
    setError(null);
    try {
      // The same requestId is sent again if this click is retried, so Stripe credits once.
      const result = await grant.mutateAsync({ amountPounds: parsed.pounds, reason: reason.trim(), requestId });
      onDone(`Added ${formatMoney(result.creditedCents, "gbp")} credit${result.balanceCents !== null ? `; balance now ${formatMoney(result.balanceCents, "gbp")}` : ""}.`);
      onClose();
    } catch (err) {
      setError(requestErrorMessage(err, "Could not add the credit."));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="dialog-grant-credit">
        <DialogHeader>
          <DialogTitle>Grant account credit — {orgName}</DialogTitle>
          <DialogDescription>Stripe takes this off the agency’s next invoices. Up to £1,000 at a time. Recorded in the admin audit log.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="credit-amount">
              Amount (£)
            </label>
            <Input id="credit-amount" inputMode="decimal" value={amount} onChange={(e) => editField(setAmount, e.target.value)} placeholder="25.00" data-testid="input-credit-amount" />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="credit-reason">
              Reason
            </label>
            <Input id="credit-reason" value={reason} maxLength={200} onChange={(e) => editField(setReason, e.target.value)} placeholder="Goodwill after an outage" data-testid="input-credit-reason" />
          </div>
          {error ? (
            <div role="alert" className="text-sm text-red-600" data-testid="text-credit-error">
              {error}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={grant.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={grant.isPending} data-testid="button-confirm-credit">
            {grant.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Add credit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Panel({ orgId, orgName, view }: { orgId: string; orgName: string; view: PlatformOrgBilling }) {
  const resync = useResyncOrgBilling(orgId);
  const [modeTarget, setModeTarget] = useState<BillingMode | null>(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const actions = panelActions(view);

  const runResync = async () => {
    setMessage(null);
    try {
      const r = await resync.mutateAsync();
      setMessage({ tone: "ok", text: `Synced from Stripe: ${r.status}${r.lockChanged ? (r.locked ? ", agency is now locked" : ", lock lifted") : ""}.` });
    } catch (err) {
      setMessage({ tone: "error", text: requestErrorMessage(err, "Could not sync from Stripe.") });
    }
  };

  return (
    <div className="space-y-4" data-testid="panel-org-billing">
      {message ? (
        <div
          role={message.tone === "ok" ? "status" : "alert"}
          className={message.tone === "ok" ? "rounded-xl bg-emerald-500/10 px-4 py-2 text-sm text-emerald-700" : "rounded-xl bg-red-500/10 px-4 py-2 text-sm text-red-700"}
          data-testid={message.tone === "ok" ? "text-billing-action-ok" : "text-billing-action-error"}
        >
          {message.text}
        </div>
      ) : null}

      <div className={CARD}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-sm font-semibold">Billing</h3>
          <div className="flex flex-wrap gap-2">
            {actions.canSwitchToStripe ? (
              <Button variant="outline" size="sm" onClick={() => setModeTarget("stripe")} data-testid="button-switch-to-stripe">
                Switch to Stripe billing
              </Button>
            ) : null}
            {view.billingMode === "stripe" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModeTarget("manual")}
                disabled={!actions.canSwitchToManual}
                title={actions.manualBlockedReason ?? undefined}
                data-testid="button-switch-to-manual"
              >
                Switch to managed by Travana
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={runResync} disabled={!actions.canResync || resync.isPending} data-testid="button-resync-billing">
              {resync.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-2 h-3.5 w-3.5" />}
              Resync from Stripe
            </Button>
            <Button size="sm" onClick={() => setCreditOpen(true)} disabled={!actions.canGrantCredit} data-testid="button-grant-credit">
              Grant credit
            </Button>
          </div>
        </div>
        {actions.manualBlockedReason ? (
          <p className="mb-2 mt-0 text-xs text-black/50 dark:text-white/50" data-testid="text-manual-blocked">
            Can’t go back to manual: {actions.manualBlockedReason}
          </p>
        ) : null}
        {!view.configured ? <p className="mb-2 mt-0 text-xs text-amber-700">This server has no Stripe key, so Stripe actions are off.</p> : null}

        <dl className="m-0">
          <Row label="Billing mode" testId="text-billing-mode">{billingModeLabel(view.billingMode)}</Row>
          <Row label="Status" testId="text-billing-status">{view.status}</Row>
          <Row label="Plan" testId="text-billing-plan">
            {view.planCode ?? "—"}
            {view.interval ? ` (${view.interval === "year" ? "yearly" : "monthly"})` : ""}
          </Row>
          <Row label="Period ends" testId="text-billing-period-end">{formatWhen(view.currentPeriodEnd)}</Row>
          <Row label="Cancels at period end" testId="text-billing-cancel">{view.cancelAtPeriodEnd ? "Yes" : "No"}</Row>
          <Row label="Paused until" testId="text-billing-paused">{view.pausedUntil ? formatWhen(view.pausedUntil) : "Not paused"}</Row>
          <Row label="Access lock" testId="text-billing-lock">{lockLabel(view)}</Row>
          <Row label="Stripe account">{view.stripeAccountMode ? (view.stripeAccountMode === "live" ? "Live" : "Test") : "Unknown"}</Row>
          <Row label="Stripe customer"><IdLink id={view.stripeCustomerId} url={view.stripeCustomerUrl} testId="link-stripe-customer" /></Row>
          <Row label="Stripe subscription"><IdLink id={view.stripeSubscriptionId} url={view.stripeSubscriptionUrl} testId="link-stripe-subscription" /></Row>
          <Row label="Last synced" testId="text-billing-last-synced">{formatWhen(view.lastSyncedAt)}</Row>
        </dl>
      </div>

      <div className={CARD}>
        <h3 className="mb-2 mt-0 text-sm font-semibold">Recent invoices</h3>
        {view.invoices.length === 0 ? (
          <p className="m-0 text-sm text-black/50 dark:text-white/50" data-testid="text-billing-no-invoices">
            No invoices yet.
          </p>
        ) : (
          <table className="w-full text-sm" data-testid="table-billing-invoices">
            <thead className="text-xs uppercase tracking-wider text-black/50 dark:text-white/50">
              <tr>
                <th className="py-2 text-left">Invoice</th>
                <th className="py-2 text-left">Issued</th>
                <th className="py-2 text-left">Status</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {view.invoices.map((i) => (
                <tr key={i.id} className="border-t border-black/5 dark:border-white/10" data-testid={`row-billing-invoice-${i.id}`}>
                  <td className="py-2">
                    {i.hostedInvoiceUrl ? (
                      <a href={i.hostedInvoiceUrl} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">
                        {i.number ?? "Draft"}
                      </a>
                    ) : (
                      (i.number ?? "Draft")
                    )}
                  </td>
                  <td className="py-2">{formatWhen(i.issuedAt)}</td>
                  <td className="py-2">
                    {i.status}
                    {i.attemptCount > 1 ? ` (${i.attemptCount} attempts)` : ""}
                  </td>
                  <td className="py-2 text-right">{formatMoney(i.totalCents, i.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ModeDialog orgId={orgId} orgName={orgName} target={modeTarget} onClose={() => setModeTarget(null)} />
      <CreditDialog orgId={orgId} orgName={orgName} open={creditOpen} onClose={() => setCreditOpen(false)} onDone={(text) => setMessage({ tone: "ok", text })} />
    </div>
  );
}

/** The Super Admin's billing tab on an agency's page: status, Stripe ids, invoices, and the four audited actions. */
export function OrgBillingTab({ orgId, orgName }: { orgId: string; orgName: string }) {
  const { data, isLoading, isError, error } = useAdminOrgBilling(orgId);
  if (isLoading) {
    return (
      <div className="flex h-24 items-center justify-center">
        <Loader2 className="h-4 w-4 animate-spin text-black/40" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700" data-testid="text-org-billing-error">
        {requestErrorMessage(error, "Could not load this agency’s billing.")}
      </div>
    );
  }
  return <Panel orgId={orgId} orgName={orgName} view={data} />;
}
