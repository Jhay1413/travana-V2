import { useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { platformGrokPrompt, platformMcpUrl, platformSetupSteps } from "@shared/isell-check/platform-prompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import {
  routineStatusText,
  shortDay,
  sortTokens,
  stamp,
  webhookUrlProblem,
  type CreatedIntegrationToken,
  type GrokRoutineTestResult,
} from "@/features/isell-check";
import {
  useCreatePlatformIsellToken,
  usePlatformIsellRoutine,
  usePlatformIsellTokens,
  useRevokePlatformIsellToken,
  useSavePlatformIsellRoutine,
  useTestPlatformIsellRoutine,
} from "../../api/use-platform-admin-isell";
import { CopyBlock } from "./copy-block";

const CARD = "rounded-2xl border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-white/5";

function TokenCard() {
  const { toast } = useToast();
  const tokens = usePlatformIsellTokens();
  const create = useCreatePlatformIsellToken();
  const revoke = useRevokePlatformIsellToken();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<CreatedIntegrationToken | null>(null);
  const list = sortTokens(tokens.data ?? []);

  const submit = () => {
    const clean = name.trim();
    if (!clean || create.isPending) return;
    create.mutate(clean, {
      onSuccess: (token) => {
        setCreated(token);
        setName("");
      },
      onError: (err) => toast({ title: "Couldn't create the token", description: requestErrorMessage(err, "Something went wrong"), variant: "destructive" }),
    });
  };

  return (
    <section className={CARD} data-testid="platform-isell-tokens">
      <h3 className="m-0 text-base font-semibold">Platform token</h3>
      <p className="mt-1 text-sm text-black/60">One token signs the platform Grok Bot in. It belongs to no agency. Revoke it and it stops working at once.</p>

      {created ? (
        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4" role="status" data-testid="platform-isell-token-reveal">
          <div className="flex items-start gap-2 text-sm font-semibold text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Copy this token now. It is shown once and cannot be found again. If you lose it, revoke it and create a new one.
          </div>
          <CopyBlock label={`Token: ${created.name}`} value={created.token} testId="platform-isell-token-value" />
          <div>
            <Button type="button" onClick={() => setCreated(null)} data-testid="platform-isell-token-done">
              I have copied it
            </Button>
          </div>
        </div>
      ) : null}

      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Token name, e.g. Platform Grok Bot" aria-label="Token name" className="min-w-0 flex-1" data-testid="input-platform-token-name" />
        <Button type="submit" disabled={!name.trim() || create.isPending} data-testid="button-platform-token-create">
          {create.isPending ? "Creating…" : "Create token"}
        </Button>
      </form>

      {tokens.isLoading ? (
        <div className="mt-3 flex items-center gap-2 text-sm text-black/60">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : tokens.isError ? (
        <p className="mt-3 text-sm text-red-600" data-testid="platform-isell-tokens-error">
          Couldn't load the tokens. Refresh to try again.
        </p>
      ) : list.length === 0 ? (
        <p className="mt-3 text-sm text-black/60" data-testid="platform-isell-tokens-empty">
          No token yet. Create one to connect the platform Grok Bot.
        </p>
      ) : (
        <ul className="m-0 mt-3 list-none p-0" data-testid="platform-isell-tokens-list">
          {list.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 border-t border-black/5 py-2.5 first:border-t-0" data-testid={`platform-isell-token-row-${t.id}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t.name}</span>
                  <code className="text-xs text-black/60">{t.prefix}…</code>
                  {t.revokedAt ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Revoked {shortDay(t.revokedAt)}</span> : null}
                </div>
                <div className="text-xs text-black/60">
                  Created {shortDay(t.createdAt)} · {t.lastUsedAt ? `last used ${stamp(t.lastUsedAt)}` : "never used"}
                </div>
              </div>
              {t.revokedAt ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => {
                    if (!window.confirm(`Revoke "${t.name}"? The platform Grok Bot is signed out straight away.`)) return;
                    revoke.mutate(t.id, { onError: (err) => toast({ title: "Couldn't revoke the token", description: requestErrorMessage(err, "Something went wrong"), variant: "destructive" }) });
                  }}
                  data-testid={`button-platform-token-revoke-${t.id}`}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RoutineCard() {
  const { toast } = useToast();
  const routine = usePlatformIsellRoutine();
  const save = useSavePlatformIsellRoutine();
  const test = useTestPlatformIsellRoutine();
  const data = routine.data;
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [testResult, setTestResult] = useState<GrokRoutineTestResult | null>(null);

  useEffect(() => {
    if (data) setEnabled(data.enabled);
  }, [data?.enabled]);

  const problem = webhookUrlProblem(url);
  const needsKey = enabled && !data?.hasSecret && secret.trim() === "";
  const needsUrl = enabled && !data?.hasUrl && url.trim() === "";
  const dirty = !!data && (url.trim() !== "" || enabled !== data.enabled || secret !== "");

  const submit = () => {
    if (problem) return;
    save.mutate(
      { ...(url.trim() === "" ? {} : { webhook_url: url.trim() }), enabled, ...(secret !== "" ? { secret } : {}) },
      {
        onSuccess: () => {
          setSecret("");
          setUrl("");
          toast({ title: "Platform routine saved" });
        },
        onError: (err) => toast({ title: "Couldn't save", description: requestErrorMessage(err, "Something went wrong"), variant: "destructive" }),
      },
    );
  };

  return (
    <section className={CARD} data-testid="platform-isell-routine">
      <h3 className="m-0 text-base font-semibold">Daily trigger</h3>
      <p className="mt-1 text-sm text-black/60">
        One signed call wakes the platform Grok Bot at 7am UK time, and when staff press Check iSell now (at most once every 2 minutes for the whole platform). It carries a
        count only: {"{"}date, pending{"}"}. The bot then calls list_platform_jobs. The address and the key are write-only: they can be replaced but never read back.
      </p>
      {routine.isLoading ? (
        <div className="mt-3 flex items-center gap-2 text-sm text-black/60">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : routine.isError ? (
        <p className="mt-3 text-sm text-red-600" data-testid="platform-isell-routine-error">
          Couldn't load the trigger settings. Refresh to try again.
        </p>
      ) : (
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="block space-y-1">
            <span className="text-sm font-medium">Webhook URL</span>
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={data?.hasUrl ? `Saved: ${data.urlPreview ?? ""}. Leave blank to keep it` : "https://…"}
              inputMode="url"
              autoComplete="off"
              data-testid="input-platform-webhook-url"
            />
          </label>
          {problem ? (
            <p className="m-0 text-xs text-red-600" data-testid="platform-webhook-problem">
              {problem}
            </p>
          ) : null}
          <label className="block space-y-1">
            <span className="text-sm font-medium">Webhook key</span>
            <Input
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={data?.hasSecret ? "Saved. Leave blank to keep it" : "At least 16 characters"}
              autoComplete="new-password"
              data-testid="input-platform-webhook-key"
            />
          </label>
          <label className="flex items-center gap-3 text-sm font-medium">
            <Switch checked={enabled} onCheckedChange={setEnabled} data-testid="switch-platform-routine-enabled" />
            Call Grok automatically
          </label>
          {needsKey || needsUrl ? (
            <p className="m-0 text-xs text-amber-700" data-testid="platform-routine-needed">
              Add a webhook URL and a key before switching the trigger on.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={!dirty || !!problem || needsKey || needsUrl || save.isPending} data-testid="button-platform-routine-save">
              {save.isPending ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!data?.hasUrl || !data.hasSecret || test.isPending || dirty}
              onClick={() => {
                setTestResult(null);
                test.mutate(undefined, {
                  onSuccess: (r) => setTestResult(r),
                  onError: (err) => setTestResult({ ok: false, status: "failed", httpStatus: null, error: requestErrorMessage(err, "Something went wrong") }),
                });
              }}
              data-testid="button-platform-routine-test"
            >
              {test.isPending ? "Sending…" : "Send test"}
            </Button>
          </div>
          {testResult ? (
            <p className={`m-0 text-sm font-semibold ${testResult.ok ? "text-emerald-700" : "text-red-700"}`} role="status" data-testid="platform-test-result">
              {testResult.ok ? `Test delivered (HTTP ${testResult.httpStatus ?? "ok"}).` : `Test failed${testResult.error ? `: ${testResult.error}` : "."}`}
            </p>
          ) : null}
          {data ? (
            <div className="flex flex-col gap-1 border-t border-black/5 pt-3 text-xs text-black/60" data-testid="platform-routine-status">
              <span data-testid="platform-routine-last">{routineStatusText(data, stamp)}</span>
              <span data-testid="platform-routine-pending">{data.pendingJobs} waiting for the platform Grok Bot</span>
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}

/** Super Admin page: everything the ONE platform Grok Bot needs (token, trigger, connector address and the routine prompt). */
export function PlatformGrokPage() {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4" data-testid="platform-grok-page">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Platform Grok Bot</h1>
        <p className="mt-1 text-sm text-black/60">
          One Grok Bot reads iSell for every agency that is on the Travana platform mode. Each agency's iSell login lives in the Grok vault, never in Travana. Travana only
          knows the vault entry's name.
        </p>
      </div>

      <section className={CARD} data-testid="platform-isell-connector">
        <h3 className="m-0 text-base font-semibold">Connect the bot</h3>
        <div className="mt-3 flex flex-col gap-3">
          <CopyBlock label="MCP connector address" value={platformMcpUrl(origin)} testId="platform-isell-mcp-url" />
          <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm" data-testid="platform-isell-setup-steps">
            {platformSetupSteps(origin).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      </section>

      <TokenCard />
      <RoutineCard />

      <section className={CARD} data-testid="platform-isell-prompt-card">
        <h3 className="m-0 text-base font-semibold">Grok routine prompt</h3>
        <p className="mt-1 text-sm text-black/60">Paste this into the platform routine. It holds no secret.</p>
        <div className="mt-3">
          <CopyBlock label="Prompt" value={platformGrokPrompt()} testId="platform-isell-prompt" multiline />
        </div>
      </section>
    </div>
  );
}
