import { Mail } from "lucide-react";
import { channelCopy, connectNote } from "../../lib/channel-copy";
import type { TypeSummary } from "../../lib/channel-view";
import { BTN_AMBER, FOCUS } from "../page-classes";

interface ConnectSectionProps {
  summary: TypeSummary;
  busy: boolean;
  error: string;
  onConnect: (type: string) => void;
  onDelegate: (type: string) => void;
}

/** A channel with no account yet: what Travana will be able to do, and the Connect button. */
export function ConnectSection({ summary, busy, error, onConnect, onDelegate }: ConnectSectionProps) {
  const { type, label } = summary;
  return (
    <div className="flex flex-col gap-3.5" data-testid={`detail-not-connected-${type}`}>
      <p className="m-0 rounded-[12px] border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-3 text-[13px] text-[#374151]">{connectNote(type)}</p>
      <div className="text-[13px]">
        <b className="font-semibold">Travana will be able to:</b>
        {channelCopy(type).scopes.map((s) => (
          <div key={s} className="flex items-center gap-2 py-1 text-[#374151]">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#047857" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12 5 5 9-10" />
            </svg>
            {s}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_AMBER} disabled={busy} onClick={() => onConnect(type)} aria-label={`Connect ${label}`} data-testid={`button-connect-${type}`}>
          Connect
        </button>
        <span role="status" className="text-[13px] font-semibold text-[#B91C1C]" data-testid="text-integrations-connect-error">
          {error}
        </span>
      </div>
      <DelegateLink type={type} label={label} onDelegate={onDelegate} />
    </div>
  );
}

/** "Email link to a colleague": a text link under the Connect button. */
export function DelegateLink({ type, label, onDelegate }: { type: string; label: string; onDelegate: (type: string) => void }) {
  return (
    <button
      type="button"
      className={`inline-flex w-fit items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-semibold text-[#B45309] underline hover:text-[#92400E] ${FOCUS}`}
      aria-label={`Email link to a colleague to connect ${label}`}
      onClick={() => onDelegate(type)}
      data-testid={`button-delegate-${type}`}
    >
      <Mail className="h-3.5 w-3.5" aria-hidden />
      Email link to a colleague
    </button>
  );
}
