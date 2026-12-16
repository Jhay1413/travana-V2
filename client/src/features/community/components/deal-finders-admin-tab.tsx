import { useState } from "react";
import { KeyRound, Loader2, Plus, UserCheck, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import {
  useCreateDealFinderAccount,
  useDealFinderAccounts,
  useDeactivateDealFinder,
  useReactivateDealFinder,
  useResetDealFinderPassword,
} from "../api/use-deal-finder-queries";
import {
  DEAL_FINDER_MIN_PASSWORD,
  formatLastActive,
  validateDealFinderPassword,
  validateNewDealFinder,
  type NewDealFinderDraft,
} from "../lib/deal-finder-form";
import type { DealFinderAccount } from "../types";

const EMPTY_DRAFT: NewDealFinderDraft = { firstName: "", lastName: "", email: "", password: "" };

/** Super Admin: the Deal finder accounts (no agency), with create, reset password and deactivate / reactivate. */
export function DealFindersAdminTab() {
  const { toast } = useToast();
  const { data: accounts = [], isLoading, isError, error } = useDealFinderAccounts();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<DealFinderAccount | null>(null);
  const deactivate = useDeactivateDealFinder();
  const reactivate = useReactivateDealFinder();
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggleActive = async (account: DealFinderAccount) => {
    if (busyId) return;
    setBusyId(account.id);
    try {
      if (account.banned) await reactivate.mutateAsync(account.id);
      else await deactivate.mutateAsync(account.id);
      toast({ title: account.banned ? "Account reactivated" : "Account deactivated", description: account.name });
    } catch (err) {
      toast({ title: "Could not change the account", description: requestErrorMessage(err, "Try again."), variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="tab-deal-finders">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <div className="text-lg font-semibold">Deal finders</div>
          <div className="text-sm text-black/50 dark:text-white/50">Accounts with no agency that add deals to Community Posts.</div>
        </div>
        <Button type="button" onClick={() => setCreating(true)} className="gap-2" data-testid="button-create-deal-finder">
          <Plus className="h-4 w-4" />
          Create deal finder
        </Button>
      </div>

      <div className="overflow-hidden rounded-3xl border border-black/10 bg-white dark:border-white/10 dark:bg-white/5">
        <table className="w-full text-sm">
          <thead className="border-b border-black/5 bg-black/[0.02] text-xs uppercase tracking-wider text-black/50 dark:border-white/10 dark:bg-white/[0.02] dark:text-white/50">
            <tr>
              <th className="px-4 py-3 text-left">Name</th>
              <th className="px-4 py-3 text-left">Email</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-left">Last active</th>
              <th className="px-4 py-3 text-left">Posts</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={6} className="px-4 py-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-black/40" /></td></tr>
            )}
            {isError && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-red-600">Failed to load deal finders: {requestErrorMessage(error, "Unknown error")}</td></tr>
            )}
            {!isLoading && !isError && accounts.map((account) => (
              <tr key={account.id} className="border-b border-black/5 last:border-0 dark:border-white/10" data-testid={`row-deal-finder-${account.id}`}>
                <td className="px-4 py-3 font-medium">{account.name}</td>
                <td className="px-4 py-3 text-black/70 dark:text-white/70">{account.email}</td>
                <td className="px-4 py-3">
                  {account.banned ? (
                    <span className="inline-flex items-center rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-700">deactivated</span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700">active</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-black/50 dark:text-white/50">{formatLastActive(account.lastActiveAt)}</td>
                <td className="px-4 py-3" data-testid={`text-deal-finder-posts-${account.id}`}>{account.postCount}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setResetting(account)} data-testid={`button-reset-password-${account.id}`}>
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset password
                    </Button>
                    <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={busyId !== null} onClick={() => void toggleActive(account)} data-testid={`button-toggle-deal-finder-${account.id}`}>
                      {account.banned ? <UserCheck className="h-3.5 w-3.5" /> : <UserX className="h-3.5 w-3.5" />}
                      {account.banned ? "Reactivate" : "Deactivate"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {!isLoading && !isError && accounts.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-black/50 dark:text-white/50">No deal finders yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {creating && <CreateDealFinderDialog onClose={() => setCreating(false)} />}
      {resetting && <ResetPasswordDialog account={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function CreateDealFinderDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const create = useCreateDealFinderAccount();
  const [draft, setDraft] = useState<NewDealFinderDraft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof NewDealFinderDraft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  const submit = async () => {
    const problem = validateNewDealFinder(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    try {
      const created = await create.mutateAsync({ ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), email: draft.email.trim() });
      toast({ title: "Deal finder created", description: `${created.name} can sign in with ${created.email}.` });
      onClose();
    } catch (err) {
      setError(requestErrorMessage(err, "Could not create the account."));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !create.isPending) onClose(); }}>
      <DialogContent data-testid="dialog-create-deal-finder">
        <DialogHeader>
          <DialogTitle>Create deal finder</DialogTitle>
          <DialogDescription>The email counts as verified, so they can sign in straight away.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="df-first">First name</Label>
              <Input id="df-first" value={draft.firstName} onChange={set("firstName")} data-testid="input-deal-finder-first-name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="df-last">Last name</Label>
              <Input id="df-last" value={draft.lastName} onChange={set("lastName")} data-testid="input-deal-finder-last-name" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-email">Email</Label>
            <Input id="df-email" type="email" value={draft.email} onChange={set("email")} data-testid="input-deal-finder-email" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-password">Password</Label>
            <Input id="df-password" type="password" autoComplete="new-password" value={draft.password} onChange={set("password")} placeholder={`At least ${DEAL_FINDER_MIN_PASSWORD} characters`} data-testid="input-deal-finder-password" />
          </div>
          {error && <p role="alert" className="text-sm font-medium text-red-600" data-testid="text-deal-finder-error">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
          <Button type="button" onClick={() => void submit()} disabled={create.isPending} data-testid="button-submit-deal-finder">
            {create.isPending ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ account, onClose }: { account: DealFinderAccount; onClose: () => void }) {
  const { toast } = useToast();
  const reset = useResetDealFinderPassword();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const problem = validateDealFinderPassword(password);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    try {
      await reset.mutateAsync({ id: account.id, password });
      toast({ title: "Password reset", description: `${account.name} is signed out everywhere and can sign in with the new password.` });
      onClose();
    } catch (err) {
      setError(requestErrorMessage(err, "Could not reset the password."));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !reset.isPending) onClose(); }}>
      <DialogContent data-testid="dialog-reset-deal-finder-password">
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>{account.name} ({account.email}) is signed out everywhere when you save.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="df-new-password">New password</Label>
          <Input id="df-new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={`At least ${DEAL_FINDER_MIN_PASSWORD} characters`} data-testid="input-deal-finder-new-password" />
          {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={reset.isPending}>Cancel</Button>
          <Button type="button" onClick={() => void submit()} disabled={reset.isPending} data-testid="button-submit-reset-password">
            {reset.isPending ? "Saving…" : "Reset password"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
