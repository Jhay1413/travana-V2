import { useMemo, useState } from "react";
import { useChannels, useChannelTypes, useDeleteChannel } from "@/features/conversations";
import type { OrgRole } from "@/types/auth/auth.types";
import { useRole, useRoles } from "@/hooks/use-role";
import { useChannelActivity, useChannelHealth, useChannelWorkspaceStatus } from "../api/use-channels-extra";
import { attentionRows, type AttentionRow } from "../lib/attention-rows";
import { filterSummaries, effectiveSelection, type ShowFilter } from "../lib/channel-filter";
import { groupChannelsByType } from "../lib/channel-groups";
import { connectableTypes } from "../lib/channel-status";
import { accountName, summariseTypes, type AccountView } from "../lib/channel-view";
import { buildTiles } from "../lib/integrations-tiles";
import { addRemoving, dropRemoving, type RemovingIds } from "../lib/removing-ids";
import { useConnectFlow } from "../state/use-connect-flow";
import { useRefreshOnReturn } from "../state/use-refresh-on-return";
import { ActivityCard } from "./activity/activity-card";
import { AttentionCard } from "./attention/attention-card";
import { ChannelsPanel } from "./channels/channels-panel";
import { PAGE_CARD } from "./page-classes";
import { DelegateDialog } from "./delegate-dialog";
import { DetailPanel, type DetailMessage } from "./detail/detail-panel";
import { IntegrationsHero } from "./hero/integrations-hero";
import { RealtimeCard } from "./realtime-card";
import { IsellCheckSection } from "./isell-check/isell-check-section";
import { channelLabel } from "../lib/channel-status";

const WRITE_ROLES: OrgRole[] = ["org_admin", "branch_manager", "platform_admin"];

/** /agency/integrations: connect, review and disconnect the agency's messaging channels, plus the real-time switch. */
export function IntegrationsPage() {
  const { hasAnyRole } = useRoles();
  const { can } = useRole();
  const status = useChannelWorkspaceStatus();
  const provisioned = status.data?.provisioned === true;
  const canWrite = hasAnyRole(WRITE_ROLES);
  const showRealtime = can("admin", "branding");
  // The iSell booking check sets up access tokens: the same owner-only gate as the real-time switch.
  const showIsellCheck = can("admin", "branding");
  useRefreshOnReturn();

  const channels = useChannels(provisioned);
  const types = useChannelTypes(provisioned);
  const health = useChannelHealth(provisioned);
  const activity = useChannelActivity(provisioned);
  const removeChannel = useDeleteChannel();
  const flow = useConnectFlow();

  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<ShowFilter>("all");
  const [delegateType, setDelegateType] = useState<string | null>(null);
  const [removingIds, setRemovingIds] = useState<RemovingIds>(() => new Set());
  const [message, setMessage] = useState<DetailMessage | null>(null);

  const connectable = useMemo(() => connectableTypes(types.data), [types.data]);
  const summaries = useMemo(
    () => summariseTypes(groupChannelsByType(connectable, channels.data), health.data),
    [connectable, channels.data, health.data],
  );
  const visible = useMemo(() => filterSummaries(summaries, { query, show }), [summaries, query, show]);
  const selectedType = effectiveSelection(summaries, picked);
  const selected = summaries.find((s) => s.type === selectedType);
  const channelsLoading = channels.isLoading || types.isLoading;
  const tiles = useMemo(
    () => buildTiles(summaries, activity.data?.autoSentThisWeek, !provisioned || channelsLoading || channels.isError),
    [summaries, activity.data, provisioned, channelsLoading, channels.isError],
  );
  const rows = useMemo(() => attentionRows(summaries), [summaries]);

  const open = (type: string) => {
    setPicked(type);
    setMessage(null);
    flow.clearError();
  };

  const connect = (type: string, reconnectOf?: string) => {
    setPicked(type);
    setMessage(null);
    void flow.connect(type, reconnectOf);
  };

  const fix = (row: AttentionRow) => connect(row.type, row.channelId);

  const disconnect = async (account: AccountView) => {
    const name = accountName(account.channel);
    setRemovingIds((ids) => addRemoving(ids, account.channel.id));
    setMessage(null);
    try {
      await removeChannel.mutateAsync(account.channel.id);
      setMessage({ text: `${name} disconnected.`, tone: "ok" });
    } catch (err) {
      setMessage({ text: `Couldn't disconnect ${name}. ${(err as Error).message}`.trim(), tone: "bad" });
    } finally {
      setRemovingIds((ids) => dropRemoving(ids, account.channel.id));
    }
  };

  return (
    <div className="text-compact -m-4 flex min-h-full min-w-0 flex-col gap-6 bg-social-page p-4 text-[14px] text-[#1F2937] md:-m-6 md:p-6" data-testid="integrations-page">
      <IntegrationsHero tiles={tiles} channelNames={summaries.map((s) => channelLabel(s.type))} />
      {status.isLoading ? null : status.isError ? (
        <section className={`${PAGE_CARD} p-[22px]`} data-testid="integrations-status-error">
          <p className="m-0 text-[13px] text-[#4B5563]">Couldn't check the messaging workspace. Refresh to try again.</p>
        </section>
      ) : !provisioned ? (
        <section className={`${PAGE_CARD} p-[22px]`} data-testid="integrations-not-provisioned">
          <p className="m-0 text-[13px] text-[#4B5563]">
            This organisation's messaging workspace isn't set up yet. It's created automatically shortly after sign-up — if this persists,
            contact support.
          </p>
        </section>
      ) : (
        <>
          <AttentionCard rows={rows} canWrite={canWrite} busy={flow.pendingType !== null} onFix={fix} />
          <div className="flex flex-wrap items-start gap-[22px]">
            <ChannelsPanel
              summaries={summaries}
              visible={visible}
              selectedType={selectedType}
              pendingType={flow.pendingType}
              loading={channelsLoading}
              failed={channels.isError}
              query={query}
              show={show}
              onQuery={setQuery}
              onShow={setShow}
              onOpen={open}
            />
            {selected && (
              <DetailPanel
                summary={selected}
                canWrite={canWrite}
                pendingType={flow.pendingType}
                connectError={flow.error}
                removingIds={removingIds}
                link={flow.link}
                message={message}
                onConnect={connect}
                onDelegate={setDelegateType}
                onDisconnect={(a) => void disconnect(a)}
                onClearLink={flow.clearLink}
              />
            )}
          </div>
          <div className="flex flex-wrap items-start gap-[22px]">
            <ActivityCard events={activity.data?.events} loading={activity.isLoading} failed={activity.isError} onRetry={() => void activity.refetch()} />
            {showRealtime && (
              <div className="min-w-0 flex-[1_1_380px]">
                <RealtimeCard />
              </div>
            )}
          </div>
          <DelegateDialog channelType={delegateType} onClose={() => setDelegateType(null)} />
        </>
      )}
      {/* Owner only, and independent of the messaging workspace (Grok Bot talks to Travana, not to SendSeven). */}
      {showIsellCheck && <IsellCheckSection />}
    </div>
  );
}
