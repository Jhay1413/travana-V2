import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  shortDay,
  sortTokens,
  stamp,
  useCreateIntegrationToken,
  useIntegrationTokens,
  useRevokeIntegrationToken,
  type CreatedIntegrationToken,
  type IntegrationTokenSummary,
} from "@/features/isell-check";
import { BTN_DANGER_OUTLINE, BTN_NAVY_SMALL, PAGE_CARD } from "../page-classes";
import { CopyField } from "./copy-field";

/** Tokens Grok Bot uses to sign in. The full token is shown once, right after it is created, and never again. */
export function IsellTokensCard() {
  const { toast } = useToast();
  const tokens = useIntegrationTokens(true);
  const create = useCreateIntegrationToken();
  const revoke = useRevokeIntegrationToken();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<CreatedIntegrationToken | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<IntegrationTokenSummary | null>(null);

  const submit = () => {
    const clean = name.trim();
    if (!clean || create.isPending) return;
    create.mutate(clean, {
      onSuccess: (token) => {
        setCreated(token);
        setName("");
      },
      onError: (err) => toast({ title: "Couldn't create the token", description: (err as Error).message, variant: "destructive" }),
    });
  };

  const confirmRevoke = () => {
    if (!revokeTarget) return;
    const target = revokeTarget;
    revoke.mutate(target.id, {
      onSuccess: () => toast({ title: "Token revoked", description: `${target.name} can no longer sign in.` }),
      onError: (err) => toast({ title: "Couldn't revoke the token", description: (err as Error).message, variant: "destructive" }),
      onSettled: () => setRevokeTarget(null),
    });
  };

  const list = sortTokens(tokens.data ?? []);

  return (
    <section className={`${PAGE_CARD} flex flex-[1_1_420px] flex-col gap-4 p-[22px]`} data-testid="isell-tokens">
      <div>
        <h3 className="m-0 text-[15px] font-semibold">Access tokens</h3>
        <p className="m-0 mt-1 text-[13px] text-[#4B5563]">One token signs Grok in as this agency only. Revoke it and it stops working at once.</p>
      </div>

      {created ? (
        <div className="flex flex-col gap-3 rounded-[14px] border border-[#F59E0B] bg-[#FFFBEB] p-4" role="status" data-testid="isell-token-reveal">
          <div className="flex items-start gap-2 text-[13px] font-semibold text-[#92400E]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Copy this token now. It is shown once and cannot be found again. If you lose it, revoke it and create a new one.
          </div>
          <CopyField label={`Token: ${created.name}`} value={created.token} testId="isell-token-value" />
          <div>
            <button type="button" className={BTN_NAVY_SMALL} onClick={() => setCreated(null)} data-testid="isell-token-done">
              I have copied it
            </button>
          </div>
        </div>
      ) : null}

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder="Token name, e.g. Grok Bot"
          aria-label="Token name"
          className="h-10 min-w-0 flex-1 rounded-[10px] border-[#CBD5E1] text-[13px]"
          data-testid="input-isell-token-name"
        />
        <button type="submit" className={BTN_NAVY_SMALL} disabled={!name.trim() || create.isPending} data-testid="button-isell-token-create">
          {create.isPending ? "Creating…" : "Create token"}
        </button>
      </form>

      {tokens.isLoading ? (
        <div className="flex items-center gap-2 text-[13px] text-[#4B5563]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : tokens.isError ? (
        <p className="m-0 text-[13px] text-[#B91C1C]" data-testid="isell-tokens-error">
          Couldn't load the tokens. Refresh to try again.
        </p>
      ) : list.length === 0 ? (
        <p className="m-0 text-[13px] text-[#4B5563]" data-testid="isell-tokens-empty">
          No tokens yet. Create one to connect Grok Bot.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0" data-testid="isell-tokens-list">
          {list.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 border-t border-[#F1F4F8] py-2.5 first:border-t-0" data-testid={`isell-token-row-${t.id}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#1F2937]">{t.name}</span>
                  <code className="text-[12px] text-[#4B5563]">{t.prefix}…</code>
                  {t.revokedAt ? (
                    <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]" data-testid={`isell-token-revoked-${t.id}`}>
                      Revoked {shortDay(t.revokedAt)}
                    </span>
                  ) : null}
                </div>
                <div className="text-[12px] text-[#4B5563]">
                  Created {shortDay(t.createdAt)} · {t.lastUsedAt ? `last used ${stamp(t.lastUsedAt)}` : "never used"}
                </div>
              </div>
              {t.revokedAt ? null : (
                <button type="button" className={BTN_DANGER_OUTLINE} onClick={() => setRevokeTarget(t)} data-testid={`button-isell-token-revoke-${t.id}`}>
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={revokeTarget !== null} onOpenChange={(open) => !revoke.isPending && !open && setRevokeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this token?</AlertDialogTitle>
            <AlertDialogDescription>
              Grok Bot will be signed out straight away{revokeTarget ? ` (${revokeTarget.name})` : ""}. This can't be undone; create a new token to reconnect.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoke.isPending}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmRevoke();
              }}
              disabled={revoke.isPending}
              data-testid="button-isell-token-revoke-confirm"
            >
              {revoke.isPending ? "Revoking…" : "Revoke token"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
