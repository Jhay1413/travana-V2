import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  routineStatusText,
  stamp,
  useGrokRoutine,
  useSaveGrokRoutine,
  useTestGrokRoutine,
  webhookUrlProblem,
  type GrokRoutineTestResult,
} from "@/features/isell-check";
import { BTN_NAVY_SMALL, BTN_OUTLINE_SMALL, PAGE_CARD } from "../page-classes";

/** The daily trigger: where Travana tells Grok which HAY numbers to check, and the secret that signs the call. */
export function IsellRoutineCard() {
  const { toast } = useToast();
  const routine = useGrokRoutine(true);
  const save = useSaveGrokRoutine();
  const test = useTestGrokRoutine();
  const data = routine.data;
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [testResult, setTestResult] = useState<GrokRoutineTestResult | null>(null);

  // Load the saved switch into the form. The address and the secret are write-only (never sent back), so those fields always
  // start empty: blank means "keep what is saved".
  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
  }, [data?.enabled]);

  const problem = webhookUrlProblem(url);
  const needsSecret = enabled && !data?.hasSecret && secret.trim() === "";
  const needsUrl = enabled && !data?.hasUrl && url.trim() === "";
  const dirty = !!data && (url.trim() !== "" || enabled !== data.enabled || secret !== "");

  const send = (input: { webhook_url?: string | null }) => {
    save.mutate(
      { ...input, enabled, ...(secret !== "" ? { secret } : {}) },
      {
        onSuccess: () => {
          setSecret("");
          setUrl("");
          toast({ title: "Grok routine saved" });
        },
        onError: (err) => toast({ title: "Couldn't save", description: (err as Error).message, variant: "destructive" }),
      },
    );
  };

  const submit = () => {
    if (problem) return;
    send(url.trim() === "" ? {} : { webhook_url: url.trim() });
  };

  const sendTest = () => {
    setTestResult(null);
    test.mutate(undefined, {
      onSuccess: (result) => setTestResult(result),
      onError: (err) => setTestResult({ ok: false, status: "failed", httpStatus: null, error: (err as Error).message }),
    });
  };

  return (
    <section className={`${PAGE_CARD} flex flex-[1_1_420px] flex-col gap-4 p-[22px]`} data-testid="isell-routine">
      <div>
        <h3 className="m-0 text-[15px] font-semibold">Daily trigger</h3>
        <p className="m-0 mt-1 text-[13px] text-[#4B5563]">
          Each morning at 7am UK time Travana sends Grok the HAY numbers to check (2 days after booking, and 4 weeks before the balance is due). Only HAY numbers are
          sent, never customer names. Without a trigger, Grok can still read the same list with list_pending_checks.
        </p>
      </div>

      {routine.isLoading ? (
        <div className="flex items-center gap-2 text-[13px] text-[#4B5563]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : routine.isError ? (
        <p className="m-0 text-[13px] text-[#B91C1C]" data-testid="isell-routine-error">
          Couldn't load the trigger settings. Refresh to try again.
        </p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="flex flex-col gap-1 text-[12px] font-semibold uppercase tracking-wide text-[#4B5563]">
            Webhook URL
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={data?.hasUrl ? `Saved: ${data.urlPreview ?? ""}. Leave blank to keep it` : "https://…"}
              inputMode="url"
              autoComplete="off"
              className="h-10 rounded-[10px] border-[#CBD5E1] text-[13px] font-normal normal-case tracking-normal"
              data-testid="input-isell-webhook-url"
            />
          </label>
          {problem ? (
            <p className="m-0 text-[12px] text-[#B91C1C]" data-testid="isell-webhook-problem">
              {problem}
            </p>
          ) : null}
          <label className="flex flex-col gap-1 text-[12px] font-semibold uppercase tracking-wide text-[#4B5563]">
            Signing secret
            <Input
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={data?.hasSecret ? "Saved. Leave blank to keep it" : "At least 16 characters"}
              autoComplete="new-password"
              className="h-10 rounded-[10px] border-[#CBD5E1] text-[13px] font-normal normal-case tracking-normal"
              data-testid="input-isell-webhook-secret"
            />
          </label>
          <p className="m-0 text-[12px] text-[#4B5563]">
            For Grok Bot, paste the routine&apos;s Webhook key here. Travana sends it as Authorization: Bearer and signs every call (X-Hub-Signature-256, plus
            X-Travana-Timestamp and X-Travana-Signature). The secret can be replaced but never read back.
          </p>
          <label className="flex items-center gap-3 text-[13px] font-semibold text-[#1F2937]">
            <Switch checked={enabled} onCheckedChange={setEnabled} data-testid="switch-isell-routine-enabled" />
            Call Grok automatically
          </label>
          <p className="m-0 -mt-1 text-[12px] text-[#4B5563]">
            When on, Travana starts the Grok routine for the 7am run and straight away when someone presses Check iSell now. When off, requests wait on the list
            until Grok fetches them. Send test works either way.
          </p>
          {needsSecret || needsUrl ? (
            <p className="m-0 text-[12px] text-[#92400E]" data-testid="isell-secret-needed">
              Add a webhook URL and a signing secret before switching the trigger on.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={BTN_NAVY_SMALL} disabled={!dirty || !!problem || needsSecret || needsUrl || save.isPending} data-testid="button-isell-routine-save">
              {save.isPending ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className={BTN_OUTLINE_SMALL}
              disabled={!data?.hasUrl || !data.hasSecret || test.isPending || dirty}
              onClick={sendTest}
              data-testid="button-isell-routine-test"
            >
              {test.isPending ? "Sending…" : "Send test"}
            </button>
            {data?.hasUrl ? (
              <button
                type="button"
                className={BTN_OUTLINE_SMALL}
                disabled={save.isPending}
                onClick={() => {
                  setEnabled(false);
                  save.mutate({ webhook_url: null, enabled: false }, { onSuccess: () => toast({ title: "Webhook address removed" }), onError: (err) => toast({ title: "Couldn't remove it", description: (err as Error).message, variant: "destructive" }) });
                }}
                data-testid="button-isell-routine-remove-url"
              >
                Remove address
              </button>
            ) : null}
          </div>
          {testResult ? (
            <p className={`m-0 text-[13px] font-semibold ${testResult.ok ? "text-[#047857]" : "text-[#B91C1C]"}`} role="status" data-testid="isell-test-result">
              {testResult.ok ? `Test delivered (HTTP ${testResult.httpStatus ?? "ok"}).` : `Test failed${testResult.error ? `: ${testResult.error}` : "."}`}
            </p>
          ) : null}
          {data ? (
            <div className="flex flex-col gap-1 border-t border-[#F1F4F8] pt-3 text-[12px] text-[#4B5563]" data-testid="isell-routine-status">
              <span data-testid="isell-routine-last">{routineStatusText(data, stamp)}</span>
              <span data-testid="isell-routine-counts">
                {data.pendingRequests} waiting for Grok · {data.noReplyRequests} with no reply in the last 30 days
              </span>
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}
