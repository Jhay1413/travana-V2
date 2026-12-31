import { useLocation } from "wouter";
import { PlugZap } from "lucide-react";
import { useMenuMode } from "@/components/layout/menu-mode-context";

/** Compact "no channel connected" notice at the top of the conversation list. */
export function NoChannelsNotice({ canConnect }: { canConnect: boolean }) {
  const { setMode } = useMenuMode();
  const [, navigate] = useLocation();

  const connect = () => {
    setMode("admin");
    navigate("/agency/integrations");
  };

  return (
    <div
      role="status"
      className="m-3 rounded-r-[10px] border-l-[3px] border-social-orange bg-[#FAFBFD] px-3.5 py-3 dark:bg-white/5"
      data-testid="inbox-no-channels"
    >
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <PlugZap className="h-4 w-4 shrink-0 text-social-orange-text" aria-hidden />
        No channels connected yet
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-social-muted">
        Customer messages from WhatsApp, Facebook and other channels will only show here once a channel is connected in
        Integrations.
      </p>
      {canConnect ? (
        <button
          type="button"
          onClick={connect}
          className="mt-2.5 h-8 rounded-lg bg-social-orange px-3 text-[12px] font-semibold text-[#1F2937] hover:bg-social-orange-text"
          data-testid="inbox-connect-channel"
        >
          Connect a channel
        </button>
      ) : (
        <p className="mt-1.5 text-[12px] font-medium">Ask your agency owner to connect one.</p>
      )}
    </div>
  );
}
