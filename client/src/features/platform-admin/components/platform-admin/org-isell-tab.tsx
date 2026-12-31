import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { ISELL_LIMITS } from "@shared/isell-check/isell-check.contract";
import { UnlimitedSwitch } from "./unlimited-switch";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestErrorMessage } from "@/lib/request-error";
import { loginFormProblem, savedLine, stamp, testLoginOutcome, type IsellMode, type IsellPauseReason, type TestLoginOutcome } from "@/features/isell-check";
import {
  useAdminIsellCredentials,
  useAdminOrgIsell,
  useConnectAdminIsell,
  usePauseAdminIsell,
  useRemoveAdminIsellCredentials,
  useResetAdminIsellTradingName,
  useResumeAdminIsell,
  useSaveAdminIsellCredentials,
  useSetAdminIsellMode,
  useTestAdminIsellLogin,
  useUpdateAdminIsell,
} from "../../api/use-platform-admin-isell";
import { MODE_CHOICES, PAUSE_CHOICES, dailyCapProblem, legacyModeNote, panelActions, statusText, tradingNameState } from "../../lib/isell-admin";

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

/**
 * Super Admin: how iSell is read for this agency. Off, or the Travana iSell reader (an agency still on an old Grok mode is
 * shown read-only). For the reader the Super Admin sets, replaces or removes the agency's iSell login (write-only: it is never
 * shown again), runs Test login, confirms the trading name Travana saw, and pauses, resumes or caps the checks.
 */
export function OrgIsellTab({ orgId, orgName }: { orgId: string; orgName: string }) {
  const { data, isLoading, isError } = useAdminOrgIsell(orgId);
  const setMode = useSetAdminIsellMode(orgId);
  const update = useUpdateAdminIsell(orgId);
  const connect = useConnectAdminIsell(orgId);
  const pause = usePauseAdminIsell(orgId);
  const resume = useResumeAdminIsell(orgId);
  const creds = useAdminIsellCredentials(orgId);
  const saveLogin = useSaveAdminIsellCredentials(orgId);
  const removeLogin = useRemoveAdminIsellCredentials(orgId);
  const testLogin = useTestAdminIsellLogin(orgId);
  const resetName = useResetAdminIsellTradingName(orgId);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [outcome, setOutcome] = useState<(TestLoginOutcome & { errorCode: string | null }) | null>(null);
  const [confirm, setConfirm] = useState<"remove" | "reset-name" | null>(null);
  const [label, setLabel] = useState("");
  const [cap, setCap] = useState("200");
  const [pauseReason, setPauseReason] = useState<IsellPauseReason>("needs_mfa");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setLabel(data.vaultLabel ?? "");
    setCap(String(data.dailyCap));
  }, [data?.vaultLabel, data?.dailyCap]);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-black/60">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </div>
    );
  }
  if (isError || !data) {
    return (
      <p className="text-sm text-red-600" data-testid="isell-tab-error">
        Could not load the iSell settings. Refresh to try again.
      </p>
    );
  }

  const actions = panelActions(data);
  const capProblem = dailyCapProblem(cap);
  const busy =
    setMode.isPending || update.isPending || connect.isPending || pause.isPending || resume.isPending || saveLogin.isPending || removeLogin.isPending || testLogin.isPending || resetName.isPending;
  const run = async (work: () => Promise<unknown>, fallback: string) => {
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(requestErrorMessage(err, fallback));
    }
  };

  const name = creds.data ? tradingNameState(creds.data) : null;
  const legacy = legacyModeNote(data.mode);
  const submitLogin = () => {
    const problem = loginFormProblem(username, password);
    if (problem) return setError(problem);
    void run(async () => {
      await saveLogin.mutateAsync({ username: username.trim(), password });
      // Write-only: the fields are emptied as soon as the login is saved.
      setUsername("");
      setPassword("");
      setOutcome(null);
    }, "Could not save the login.");
  };
  const runConfirm = () => {
    const what = confirm;
    setConfirm(null);
    if (what === "remove") void run(async () => { await removeLogin.mutateAsync(); setOutcome(null); }, "Could not remove the login.");
    if (what === "reset-name") void run(() => resetName.mutateAsync(), "Could not reset the trading name.");
  };

  const labelChanged = label.trim() !== (data.vaultLabel ?? "");
  const capChanged = cap.trim() !== String(data.dailyCap);

  return (
    <div className="space-y-4" data-testid="panel-org-isell" data-isell-mode={data.mode} data-isell-status={data.platformStatus}>
      <section className={CARD}>
        <h3 className="m-0 text-base font-semibold">How iSell is read for {orgName}</h3>
        <p className="mt-1 text-sm text-black/60 dark:text-white/60">
          The owner cannot change this. Every change is recorded in the audit log. The iSell login is write-only: nobody can read it back.
        </p>
        <div className="mt-3 grid gap-2" role="radiogroup" aria-label="iSell mode">
          {MODE_CHOICES.map((choice) => (
            <label key={choice.value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-black/10 p-3 dark:border-white/10">
              <input
                type="radio"
                name="isell-mode"
                className="mt-1"
                checked={data.mode === choice.value}
                disabled={busy}
                onChange={() => void run(() => setMode.mutateAsync(choice.value as IsellMode), "Could not change the mode.")}
                data-testid={`radio-isell-mode-${choice.value}`}
              />
              <span>
                <span className="block text-sm font-semibold">{choice.label}</span>
                <span className="block text-xs text-black/60 dark:text-white/60">{choice.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {legacy ? (
          <p className="mt-2 text-xs text-black/60" data-testid="isell-legacy-mode">
            {legacy}
          </p>
        ) : null}
        {!data.explicit ? <p className="mt-2 text-xs text-black/50">No mode has been saved yet: the agency moves to the reader once a login passes Test login.</p> : null}
      </section>

      {actions.showReaderControls ? (
        <section className={CARD} data-testid="isell-login-controls">
          <h3 className="m-0 text-base font-semibold">iSell login</h3>
          <dl className="mt-2 mb-0">
            <Row label="Login" testId="isell-login-state">
              {creds.data?.hasCredentials ? `Saved (${creds.data.usernameHint ?? "hidden"})` : "Not set"}
            </Row>
            {creds.data?.hasCredentials && savedLine(creds.data) ? <Row label="Saved">{savedLine(creds.data).replace(/^Saved /, "")}</Row> : null}
            {name ? (
              <Row label="Trading name" testId="isell-trading-name">
                {name.seenLine.replace("Trading name seen: ", "")}
                {name.confirmedLine ? <span className="ml-2 text-xs font-normal text-black/60">({name.confirmedLine})</span> : null}
              </Row>
            ) : null}
          </dl>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              submitLogin();
            }}
          >
            <label className="block space-y-1">
              <span className="text-sm font-medium">iSell username</span>
              <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false} maxLength={200} data-testid="input-isell-username" />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">iSell password</span>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={50} data-testid="input-isell-password" />
            </label>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Button type="submit" disabled={busy} data-testid="button-isell-login-save">
                {saveLogin.isPending ? "Saving…" : creds.data?.hasCredentials ? "Replace login" : "Save login"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !creds.data?.hasCredentials}
                onClick={() =>
                  void run(async () => {
                    setOutcome(null);
                    const result = await testLogin.mutateAsync();
                    setOutcome({ ...testLoginOutcome(result), errorCode: result.errorCode });
                  }, "Could not test the login.")
                }
                data-testid="button-isell-test-login"
              >
                {testLogin.isPending ? "Testing…" : "Test login"}
              </Button>
              <Button type="button" variant="outline" disabled={busy || !creds.data?.hasCredentials} onClick={() => setConfirm("remove")} data-testid="button-isell-remove-login">
                Remove login
              </Button>
            </div>
          </form>
          {outcome ? (
            <p className={`mt-3 mb-0 text-sm font-medium ${outcome.ok ? "text-emerald-700" : "text-red-600"}`} role="status" data-testid="isell-test-result" data-ok={outcome.ok ? "true" : "false"}>
              {outcome.text}
              {outcome.errorCode ? <span className="ml-2 text-xs font-normal text-black/60">({outcome.errorCode})</span> : null}
            </p>
          ) : null}
          {name ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-black/5 pt-4 dark:border-white/10">
              <span className="text-sm" data-testid="isell-trading-name-line">
                {name.seenLine}
              </span>
              <Button type="button" variant="outline" disabled={busy || !name.canReset} onClick={() => setConfirm("reset-name")} data-testid="button-isell-reset-name">
                Reset
              </Button>
              <span className="text-xs text-black/60">A passing Test login confirms the name. Reset it if it is wrong; the agency then passes Test login again.</span>
            </div>
          ) : null}
        </section>
      ) : null}

      {actions.showReaderControls ? (
        <section className={CARD} data-testid="isell-platform-controls">
          <h3 className="m-0 text-base font-semibold">Connection</h3>
          <dl className="mt-2 mb-0">
            <Row label="Status" testId="isell-status">
              {statusText(data)}
            </Row>
            {data.connectedAt ? <Row label="Connected since">{stamp(data.connectedAt)}</Row> : null}
            {data.pausedAt ? <Row label="Paused since">{stamp(data.pausedAt)}</Row> : null}
          </dl>

          <form
            className="mt-4 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (capProblem || (!labelChanged && !capChanged)) return;
              void run(
                () =>
                  update.mutateAsync({
                    ...(labelChanged ? { vaultLabel: label.trim() === "" ? null : label.trim() } : {}),
                    ...(capChanged ? { dailyCap: Number(cap.trim()) } : {}),
                  }),
                "Could not save.",
              );
            }}
          >
            {actions.showVaultLabel ? (
            <label className="block space-y-1">
              <span className="text-sm font-medium">Vault label</span>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder={`iSell - ${orgName}`} autoComplete="off" data-testid="input-isell-vault-label" />
              <span className="block text-xs text-black/60">
                The NAME of this agency's login entry in the Grok vault (old platform mode). A name only, never a password.
              </span>
            </label>
            ) : null}
            <label className="block space-y-1">
              <span className="text-sm font-medium">Daily cap (checks per day)</span>
              <Input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} data-testid="input-isell-daily-cap" />
              {capProblem ? <span className="block text-xs text-red-600">{capProblem}</span> : null}
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy || !!capProblem || (!labelChanged && !capChanged)} data-testid="button-isell-save">
                {update.isPending ? "Saving…" : "Save"}
              </Button>
              {actions.showVaultLabel && labelChanged && data.platformStatus !== "not_connected" ? (
                <span className="ml-3 text-xs text-amber-700">Changing the label un-connects the agency until you mark it connected again.</span>
              ) : null}
            </div>
          </form>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-black/5 pt-4 dark:border-white/10">
            {actions.showVaultLabel ? (
              <>
                <Button
                  onClick={() => void run(() => connect.mutateAsync(), "Could not mark it connected.")}
                  disabled={busy || !actions.canConnect}
                  title={actions.connectHint ?? undefined}
                  data-testid="button-isell-connect"
                >
                  Mark connected
                </Button>
                {actions.connectHint ? <span className="text-xs text-black/60">{actions.connectHint}</span> : null}
              </>
            ) : null}
            <select
              value={pauseReason}
              onChange={(e) => setPauseReason(e.target.value as IsellPauseReason)}
              className="h-9 rounded-md border border-black/15 bg-transparent px-2 text-sm"
              aria-label="Pause reason"
              data-testid="select-isell-pause-reason"
            >
              {PAUSE_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button variant="outline" onClick={() => void run(() => pause.mutateAsync(pauseReason), "Could not pause.")} disabled={busy || !actions.canPause} data-testid="button-isell-pause">
              Pause
            </Button>
            <Button variant="outline" onClick={() => void run(() => resume.mutateAsync(), "Could not resume.")} disabled={busy || !actions.canResume} data-testid="button-isell-resume">
              Resume
            </Button>
          </div>
        </section>
      ) : null}

      <section className={CARD} data-testid="isell-limits">
        <h3 className="m-0 text-base font-semibold">"Check unpaid in iSell" limits</h3>
        <p className="mt-1 mb-0 text-sm text-black/60 dark:text-white/60">
          One press queues up to {ISELL_LIMITS.bulkMaxPerPress} bookings, up to the plan's daily figure ({ISELL_LIMITS.defaultChecksPerDay} when the plan sets none).
        </p>
        <UnlimitedSwitch orgId={orgId} kind="isellChecks" label="No limit" hint="Lifts the per-press and daily limits. The daily cap above still controls how many checks are read a day." />
      </section>

      <section className={CARD}>
        <h3 className="m-0 text-base font-semibold">Activity</h3>
        <dl className="mt-2 mb-0">
          <Row label="Requests waiting" testId="isell-jobs-open">
            {data.jobs.open}
          </Row>
          <Row label="Checks stored today" testId="isell-jobs-today">
            {data.jobs.checksToday} of {data.dailyCap}
          </Row>
          <Row label="Given up (30 days)">{data.jobs.noReply}</Row>
          <Row label="Last check">{data.lastCheckAt ? stamp(data.lastCheckAt) : "No checks yet"}</Row>
          <Row label="Plan includes the iSell check" testId="isell-plan-allows">
            {data.planAllows ? "Yes" : "No, switched off for this plan"}
          </Row>
          <Row label="Own Grok Bot set up">{data.ownGrokSetUp ? "Yes" : "No"}</Row>
        </dl>
      </section>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "remove" ? "Remove the iSell login?" : "Reset the trading name?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "remove"
                ? `${orgName} stops being checked against iSell until a login is saved again.`
                : `Travana forgets the trading name (and its confirmation). ${orgName} must pass Test login again before any check runs.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-isell-confirm-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={runConfirm} data-testid="button-isell-confirm-ok">
              {confirm === "remove" ? "Remove login" : "Reset"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {error ? (
        <p className="text-sm text-red-600" role="alert" data-testid="isell-tab-action-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
