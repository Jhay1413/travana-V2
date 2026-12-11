import { useMemo, useState } from "react";
import { useChannels } from "@/features/conversations";
// The integrations feature only exports its page, so the chooser's pieces are imported by path.
import { useChannelHealth, useChannelWorkspaceStatus } from "@/features/integrations/api/use-channels-extra";
import { useUpdateTemplateSettings, useWhatsappTemplates } from "@/features/integrations/api/use-whatsapp-templates";
import { UpdateTemplateCard } from "@/features/integrations/components/update-template-card";
import { channelName, connectedWhatsappChannels } from "@/features/integrations/lib/whatsapp-channels";
import { HELP, SEGMENT_BASE, SEGMENT_OFF, SEGMENT_ON, SEGMENTED } from "../classes";
import { cn } from "@/lib/utils";

/**
 * The "General update" template chooser (replaces the one on the Integrations page): which approved template
 * carries an agent's message once the client's 24-hour window has closed.
 */
export function GeneralUpdateTemplateChooser() {
  const status = useChannelWorkspaceStatus();
  const provisioned = status.data?.provisioned === true;
  const channels = useChannels(provisioned);
  const health = useChannelHealth(provisioned);
  const waChannels = useMemo(() => connectedWhatsappChannels(channels.data, health.data), [channels.data, health.data]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const channel = waChannels.find((c) => c.id === pickedId) ?? waChannels[0];
  const list = useWhatsappTemplates(channel?.id ?? null);
  const settings = useUpdateTemplateSettings(true);

  if (status.isLoading || (provisioned && channels.isLoading)) return null;
  if (!channel) {
    return (
      <p className={HELP} data-testid="updates-template-no-whatsapp">
        Connect WhatsApp on the Integrations page to choose a template for updates sent after the 24 hours.
      </p>
    );
  }

  return (
    <div className="mt-3 flex min-w-0 flex-col gap-3" data-testid="updates-template-chooser">
      {waChannels.length > 1 && (
        <div role="group" aria-label="WhatsApp number" className={SEGMENTED} data-testid="updates-template-number">
          {waChannels.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === channel.id}
              onClick={() => setPickedId(c.id)}
              className={cn(SEGMENT_BASE, c.id === channel.id ? SEGMENT_ON : SEGMENT_OFF)}
              data-testid={`updates-template-number-${c.id}`}
            >
              {channelName(c)}
            </button>
          ))}
        </div>
      )}
      <UpdateTemplateCard
        key={channel.id}
        channelId={channel.id}
        templates={list.data?.templates ?? []}
        templatesLoading={list.isLoading}
        templatesError={list.isError}
        settings={settings.data}
        settingsLoading={settings.isLoading}
        channels={waChannels}
      />
    </div>
  );
}
