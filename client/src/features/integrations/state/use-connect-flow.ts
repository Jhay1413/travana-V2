import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCreateConnectToken } from "@/features/conversations";
import { integrationsKeys } from "../api/use-channels-extra";
import type { ReadyLink } from "../components/link-panel";
import { connectRedirectUrl } from "../lib/channel-status";

/** How long after a Reconnect the activity list is read again (the server writes its note without making the person wait). */
const REFRESH_AFTER_NOTE_MS = 1500;

/**
 * Generates a connect link for one channel type, opens it in a new tab and keeps it for the "Link ready" panel.
 * Pass `reconnectOf` (the channel id) only from Reconnect / Finish setup: the server then notes "reconnect started".
 */
export function useConnectFlow() {
  const qc = useQueryClient();
  const createToken = useCreateConnectToken();
  const [link, setLink] = useState<ReadyLink | null>(null);
  const [pendingType, setPendingType] = useState<string | null>(null);
  const [error, setError] = useState<string>("");

  const connect = async (channelType: string, reconnectOf?: string) => {
    // Open the tab synchronously in the click so Safari/Firefox don't treat it as a blocked popup.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    setPendingType(channelType);
    setError("");
    try {
      const result = await createToken.mutateAsync({
        allowed_channel_types: [channelType],
        partner_redirect_url: connectRedirectUrl(window.location.origin, window.location.protocol),
        ...(reconnectOf ? { reconnectOf } : {}),
      });
      setLink({ channelType, url: result.connect_url, expiresAt: result.expires_at });
      if (tab) tab.location.href = result.connect_url;
      // The server notes the reconnect after it has answered, so the list is refreshed a moment later.
      if (reconnectOf) setTimeout(() => void qc.invalidateQueries({ queryKey: integrationsKeys.activity() }), REFRESH_AFTER_NOTE_MS);
    } catch (err) {
      tab?.close();
      setError((err as Error).message || "Couldn't create the link. Try again.");
    } finally {
      setPendingType(null);
    }
  };

  return { connect, pendingType, link, error, clearError: () => setError(""), clearLink: () => setLink(null) };
}
