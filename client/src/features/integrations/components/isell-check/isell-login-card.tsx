import { useState } from "react";
import { Loader2 } from "lucide-react";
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
import { requestErrorMessage } from "@/lib/request-error";
import {
  LOGIN_CARD_INTRO,
  loginStatus,
  loginUsageLines,
  savedLine,
  testLoginOutcome,
  useIsellCredentials,
  useIsellSettings,
  useRemoveIsellCredentials,
  useTestIsellLogin,
  type LoginTone,
  type TestLoginOutcome,
} from "@/features/isell-check";
import { BTN_DANGER_OUTLINE, BTN_NAVY_SMALL, BTN_OUTLINE_SMALL, MUTED, PAGE_CARD } from "../page-classes";
import { IsellLoginForm } from "./isell-login-form";

const TONE: Record<LoginTone, string> = {
  ok: "bg-[#ECFDF5] text-[#047857]",
  warn: "bg-[#FEF3C7] text-[#92400E]",
  bad: "bg-[#FEE2E2] text-[#B91C1C]",
  neutral: "bg-[#F1F4F8] text-[#4B5563]",
};

/**
 * The agency's iSell login: Travana reads iSell with it (read only). Write-only for the owner: only a hint of the username,
 * who saved it and when, and how the connection is going are ever shown.
 */
export function IsellLoginCard() {
  const creds = useIsellCredentials(true);
  const settings = useIsellSettings(true);
  const test = useTestIsellLogin();
  const remove = useRemoveIsellCredentials();
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [outcome, setOutcome] = useState<TestLoginOutcome | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const runTest = () => {
    setOutcome(null);
    setActionError(null);
    test.mutate(undefined, {
      onSuccess: (result) => setOutcome(testLoginOutcome(result)),
      // The server's own words win here: they carry the "3 tries in 15 minutes" limit message.
      onError: (err) => setActionError(requestErrorMessage(err, "Couldn't test the login. Try again in a few minutes.")),
    });
  };

  const runRemove = () => {
    remove.mutate(undefined, {
      onSuccess: () => {
        setOutcome(null);
        setActionError(null);
      },
      onError: (err) => setActionError(requestErrorMessage(err, "Couldn't remove the login.")),
      onSettled: () => setConfirmRemove(false),
    });
  };

  const c = creds.data;
  const hasLogin = Boolean(c?.hasCredentials);
  const status = c ? loginStatus(c) : null;
  const usage = loginUsageLines(settings.data?.platform);

  return (
    <section className={`${PAGE_CARD} flex flex-[1_1_520px] flex-col gap-4 p-[22px]`} data-testid="isell-login-card" data-login-state={!c ? "loading" : hasLogin ? "saved" : "not-set"}>
      <div>
        <h3 className="m-0 text-[15px] font-semibold">iSell login</h3>
        <p className={`m-0 mt-1 text-[13px] ${MUTED}`} data-testid="isell-login-intro">
          {LOGIN_CARD_INTRO}
        </p>
      </div>

      {creds.isLoading ? (
        <div className={`flex items-center gap-2 text-[13px] ${MUTED}`} data-testid="isell-login-loading">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : creds.isError || !c ? (
        <p className="m-0 text-[13px] text-[#B91C1C]" data-testid="isell-login-error">
          Couldn&apos;t load the iSell login. Refresh to try again.
        </p>
      ) : !hasLogin || editing ? (
        <IsellLoginForm
          submitLabel={hasLogin ? "Save new login" : "Save login"}
          onSaved={() => {
            setEditing(false);
            setOutcome(null);
            setActionError(null);
          }}
          onCancel={hasLogin ? () => setEditing(false) : undefined}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {status ? (
              <span className={`rounded-full px-3 py-1 text-[12px] font-semibold ${TONE[status.tone]}`} data-testid="isell-login-status" data-status={c.status}>
                {status.label}
              </span>
            ) : null}
            <span className="text-[13px] text-[#1F2937]" data-testid="isell-login-hint">
              Username <code className="text-[12px]">{c.usernameHint ?? "saved"}</code>
            </span>
            <span className={`text-[12px] ${MUTED}`} data-testid="isell-login-saved">
              {savedLine(c)}
            </span>
          </div>
          {status ? (
            <p className="m-0 text-[13px] text-[#1F2937]" data-testid="isell-login-meaning">
              {status.meaning}
            </p>
          ) : null}
          {usage ? (
            <div className="flex flex-col gap-1 border-t border-[#F1F4F8] pt-3 text-[12px] text-[#4B5563]">
              <span data-testid="isell-login-cap">{usage.capLine}</span>
              <span data-testid="isell-login-last">{usage.lastCheckLine}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BTN_NAVY_SMALL} onClick={runTest} disabled={test.isPending || remove.isPending} data-testid="button-isell-test-login">
              {test.isPending ? "Testing…" : "Test login"}
            </button>
            <button type="button" className={BTN_OUTLINE_SMALL} onClick={() => setEditing(true)} disabled={test.isPending || remove.isPending} data-testid="button-isell-change-login">
              Change login
            </button>
            <button type="button" className={BTN_DANGER_OUTLINE} onClick={() => setConfirmRemove(true)} disabled={test.isPending || remove.isPending} data-testid="button-isell-remove-login">
              Remove login
            </button>
          </div>
        </>
      )}

      {outcome ? (
        <p className={`m-0 text-[13px] font-semibold ${outcome.ok ? "text-[#047857]" : "text-[#B91C1C]"}`} role="status" data-testid="isell-test-result" data-ok={outcome.ok ? "true" : "false"}>
          {outcome.text}
        </p>
      ) : null}
      {actionError ? (
        <p className="m-0 text-[13px] text-[#B91C1C]" role="alert" data-testid="isell-login-action-error">
          {actionError}
        </p>
      ) : null}

      <AlertDialog open={confirmRemove} onOpenChange={(open) => !remove.isPending && setConfirmRemove(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the iSell login?</AlertDialogTitle>
            <AlertDialogDescription>Travana will stop checking your bookings against iSell until you save a login again. Nothing is changed in iSell.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending} data-testid="button-isell-remove-cancel">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={runRemove} disabled={remove.isPending} className="bg-rose-600 hover:bg-rose-700" data-testid="button-isell-remove-confirm">
              Remove login
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
