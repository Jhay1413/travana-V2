import { useState } from "react";
import { apiErrorMessage, useAutoMessages, useSendAutoTest } from "@/features/message-centre";
import type { AutoMessageKey, TestSendResult } from "@/features/message-centre";
import { NO_TEST_TEXT, testCandidates } from "../../lib/test-send";
import { BTN_NAVY, BTN_NAVY_LARGE } from "../page-classes";

/**
 * "Send a test" (WhatsApp only): picks one of the automatic messages that can be tested and sends it, with the server's
 * own rules, to the caller's own number. Shown only when the agency's automatic channel is WhatsApp.
 */
export function SendTestButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const view = useAutoMessages();
  if (!view.data || view.data.channel !== "whatsapp") return null;
  return (
    <button type="button" className={BTN_NAVY_LARGE} aria-expanded={open} onClick={onToggle} data-testid="button-send-test">
      Send a test
    </button>
  );
}

export function SendTestPanel() {
  const view = useAutoMessages();
  const send = useSendAutoTest();
  const [picked, setPicked] = useState<AutoMessageKey | "">("");
  const [result, setResult] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  const candidates = testCandidates(view.data);
  const key = candidates.some((c) => c.key === picked) ? picked : (candidates[0]?.key ?? "");

  const run = async () => {
    if (!key) return;
    setResult(null);
    try {
      const out: TestSendResult = await send.mutateAsync(key);
      setResult({ text: out.message, tone: out.status === "sent" ? "ok" : "bad" });
    } catch (err) {
      setResult({ text: apiErrorMessage(err), tone: "bad" });
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[12px] border border-[#E3E8EF] bg-[#F8FAFC] p-3.5" data-testid="integrations-send-test">
      {candidates.length === 0 ? (
        <p className="m-0 text-[13px] text-[#374151]" data-testid="text-no-test">
          {NO_TEST_TEXT}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="sr-only" htmlFor="integrations-test-message">
            Message to test
          </label>
          <select
            id="integrations-test-message"
            value={key}
            onChange={(e) => setPicked(e.target.value as AutoMessageKey)}
            className="h-[44px] min-w-[200px] rounded-[12px] border border-[#CBD5E1] bg-white px-3 text-[14px]"
            data-testid="select-test-message"
          >
            {candidates.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
          <button type="button" className={BTN_NAVY} disabled={send.isPending} onClick={() => void run()} data-testid="button-send-test-confirm">
            {send.isPending ? "Sending…" : "Send test"}
          </button>
        </div>
      )}
      {result && (
        <span role="status" className="text-[13px] font-semibold" style={{ color: result.tone === "ok" ? "#047857" : "#B45309" }} data-testid="text-send-test-result" data-tone={result.tone}>
          {result.text}
        </span>
      )}
    </div>
  );
}
