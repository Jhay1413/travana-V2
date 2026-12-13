import { useState } from "react";
import { Loader2 } from "lucide-react";
import { accountName, accountSubtitle, type AccountView } from "../../lib/channel-view";
import type { RemovingIds } from "../../lib/removing-ids";
import { Pill } from "../pill";
import { BTN_DANGER, BTN_DANGER_OUTLINE, BTN_NAVY_SMALL, BTN_OUTLINE_MEDIUM } from "../page-classes";

interface AccountsListProps {
  accounts: AccountView[];
  canWrite: boolean;
  busy: boolean;
  /** Whether the agency can still connect this type; when false there is no Reconnect / Finish setup button. */
  connectable: boolean;
  /** Accounts being disconnected right now (several may be in flight). */
  removingIds: RemovingIds;
  onFix: (account: AccountView) => void;
  onDisconnect: (account: AccountView) => void;
}

function Avatar({ account }: { account: AccountView }) {
  const c = account.channel;
  if (c.avatar_url) return <img src={c.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />;
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#F1F4F8] text-[12px] font-semibold text-[#4B5563]" aria-hidden>
      {accountName(c).charAt(0).toUpperCase()}
    </span>
  );
}

/** Every account of the channel: name, number, its own status, Reconnect when needed, and Disconnect with an inline confirm. */
export function AccountsList({ accounts, canWrite, busy, connectable, removingIds, onFix, onDisconnect }: AccountsListProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  return (
    <div data-testid="detail-accounts">
      {accounts.map((a) => {
        const c = a.channel;
        const name = accountName(c);
        const needsFix = a.pill === "error" || a.pill === "warn";
        const removing = removingIds.has(c.id);
        return (
          <div key={c.id} className="flex flex-wrap items-center gap-3 border-t border-[#F1F4F8] py-2.5" data-testid={`channel-row-${c.id}`}>
            <Avatar account={a} />
            <div className="min-w-0 flex-[1_1_160px]">
              <div className="truncate text-[14px] font-semibold">{name}</div>
              <div className="truncate text-[12px] text-[#4B5563]">{accountSubtitle(c)}</div>
            </div>
            <Pill kind={a.pill} />
            {canWrite && connectable && needsFix && (
              <button type="button" className={BTN_NAVY_SMALL} disabled={busy} aria-label={`${a.pill === "error" ? "Reconnect" : "Finish setup for"} ${name}`} onClick={() => onFix(a)} data-testid={`button-reconnect-${c.id}`}>
                {a.pill === "error" ? "Reconnect" : "Finish setup"}
              </button>
            )}
            {canWrite &&
              (confirmId === c.id ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-[#B91C1C]">Stop messages from {name}?</span>
                  <button
                    type="button"
                    className={BTN_DANGER}
                    disabled={removing}
                    onClick={() => {
                      setConfirmId(null);
                      onDisconnect(a);
                    }}
                    data-testid="button-confirm-disconnect"
                  >
                    Yes, disconnect
                  </button>
                  <button type="button" className={BTN_OUTLINE_MEDIUM} onClick={() => setConfirmId(null)} data-testid="button-cancel-disconnect">
                    Keep it
                  </button>
                </span>
              ) : (
                <button type="button" className={BTN_DANGER_OUTLINE} disabled={removing} aria-label={`Disconnect ${name}`} onClick={() => setConfirmId(c.id)} data-testid={`button-disconnect-${c.id}`}>
                  {removing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : "Disconnect"}
                </button>
              ))}
          </div>
        );
      })}
    </div>
  );
}
