import { useState } from "react";
import { attentionRows, type AttentionRow } from "../../lib/attention-rows";
import type { AccountView, TypeSummary } from "../../lib/channel-view";
import type { RemovingIds } from "../../lib/removing-ids";
import { LinkPanel, type ReadyLink } from "../link-panel";
import { PAGE_CARD } from "../page-classes";
import { AccountsList } from "./accounts-list";
import { BusyBox } from "./busy-box";
import { ConnectSection, DelegateLink } from "./connect-section";
import { DetailHead } from "./detail-head";
import { ProblemBox } from "./problem-box";
import { SendTestButton, SendTestPanel } from "./send-test";
import { WhatItDoes } from "./what-it-does";
import { BTN_OUTLINE_LARGE } from "../page-classes";

export interface DetailMessage {
  text: string;
  tone: "ok" | "bad";
}

interface DetailPanelProps {
  summary: TypeSummary;
  canWrite: boolean;
  pendingType: string | null;
  connectError: string;
  removingIds: RemovingIds;
  link: ReadyLink | null;
  message: DetailMessage | null;
  onConnect: (type: string, reconnectOf?: string) => void;
  onDelegate: (type: string) => void;
  onDisconnect: (account: AccountView) => void;
  onClearLink: () => void;
}

/** The selected channel: not connected, connecting, a problem, or connected with its accounts. */
export function DetailPanel({ summary, canWrite, pendingType, connectError, removingIds, link, message, onConnect, onDelegate, onDisconnect, onClearLink }: DetailPanelProps) {
  const [testOpen, setTestOpen] = useState(false);
  const busy = pendingType === summary.type;
  const anyBusy = pendingType !== null;
  const hasAccounts = summary.accounts.length > 0;
  const problem = attentionRows([summary])[0];
  const fix = (row: AttentionRow) => onConnect(row.type, row.channelId);

  return (
    <section aria-labelledby="ig-det" className={`${PAGE_CARD} flex flex-[1_1_380px] flex-col gap-4 p-[22px]`} data-testid="integrations-detail" data-type={summary.type}>
      <DetailHead summary={summary} pendingType={pendingType} />

      {busy ? (
        <BusyBox name={summary.label} />
      ) : !hasAccounts ? (
        canWrite && summary.connectable ? (
          <ConnectSection summary={summary} busy={anyBusy} error={connectError} onConnect={(t) => onConnect(t)} onDelegate={onDelegate} />
        ) : (
          <p className="m-0 text-[13px] text-[#4B5563]">Not connected. Ask an admin to connect it.</p>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {problem && <ProblemBox row={problem} canWrite={canWrite} busy={anyBusy} onFix={fix} />}
          <AccountsList
            accounts={summary.accounts}
            canWrite={canWrite}
            busy={anyBusy}
            connectable={summary.connectable}
            removingIds={removingIds}
            onFix={(a) => onConnect(summary.type, a.channel.id)}
            onDisconnect={onDisconnect}
          />
          <WhatItDoes type={summary.type} />
          {canWrite && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                {summary.type === "whatsapp" && <SendTestButton open={testOpen} onToggle={() => setTestOpen((o) => !o)} />}
                {summary.connectable && (
                  <button type="button" className={BTN_OUTLINE_LARGE} disabled={anyBusy} aria-label={`Connect another ${summary.label} account`} onClick={() => onConnect(summary.type)} data-testid={`button-connect-${summary.type}`}>
                    Connect another
                  </button>
                )}
                <span role="status" className="text-[13px] font-semibold text-[#B91C1C]" data-testid="text-integrations-connect-error">
                  {connectError}
                </span>
              </div>
              {summary.type === "whatsapp" && testOpen && <SendTestPanel />}
              {summary.connectable && <DelegateLink type={summary.type} label={summary.label} onDelegate={onDelegate} />}
            </div>
          )}
        </div>
      )}

      {link && link.channelType === summary.type && <LinkPanel link={link} onClose={onClearLink} />}

      <span role="status" className="text-[13px] font-semibold" style={{ color: message?.tone === "bad" ? "#B91C1C" : "#047857" }} data-testid="text-integrations-status">
        {message?.text ?? ""}
      </span>
    </section>
  );
}
