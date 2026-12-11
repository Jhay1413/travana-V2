import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useRole } from "@/hooks/use-role";
import { useBotConfig, useConnectWebhook, useDisconnectWebhook } from "@/features/ai-assistant/api/use-bot-config";
import { CARD } from "./classes";

/**
 * Real-time messages switch (the SendSeven webhook that makes the inbox live). Moved here from the old
 * Messaging page. Org-admin only, the same check the old page used: "branding" is this codebase's
 * de-facto org-admin settings gate, so everyone else sees nothing.
 */
export function RealtimeCard() {
  const { can } = useRole();
  const { toast } = useToast();
  const allowed = can("admin", "branding");
  const { data, isLoading } = useBotConfig();
  const connectWebhook = useConnectWebhook();
  const disconnectWebhook = useDisconnectWebhook();
  if (!allowed) return null;

  const status = data?.autoReply;
  const busy = connectWebhook.isPending || disconnectWebhook.isPending;

  const toggle = (checked: boolean) => {
    const mutation = checked ? connectWebhook : disconnectWebhook;
    mutation.mutate(undefined, {
      onSuccess: () =>
        toast({
          title: checked ? "Real-time messaging on" : "Real-time messaging off",
          description: checked ? "New messages now arrive instantly." : "The inbox will only update when refreshed.",
        }),
      onError: (err) =>
        toast({
          title: checked ? "Couldn't turn on real-time messaging" : "Couldn't turn it off",
          description: (err as Error).message,
          variant: "destructive",
        }),
    });
  };

  return (
    <section className={CARD} data-testid="integrations-realtime">
      {isLoading ? (
        <div className="flex items-center gap-2 py-2 text-[13px] text-social-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : !status?.provisioned ? null : (
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold xl:text-[15px]">Real-time messages</h2>
            <p className="mt-1 text-[13px] text-social-muted xl:text-[14px]">
              Deliver new messages to the inbox the moment they arrive, with a notification for your team. With this off, staff only see
              new messages when they refresh.
            </p>
            <p className="mt-2 text-[12px] text-social-muted">
              {status.webhookConnected ? "Connected — messages arrive instantly." : "Not connected — the inbox updates on refresh only."}
              {status.enabled && " AI auto-reply is on and depends on this staying connected."}
            </p>
          </div>
          <Switch checked={status.webhookConnected} disabled={busy} onCheckedChange={toggle} data-testid="switch-realtime-messaging" />
        </div>
      )}
    </section>
  );
}
