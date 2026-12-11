import type { SsChannel, SsChannelHealth } from "./channels.types";

/**
 * True when the provider says this number's connection was dropped and has to be reconnected by hand
 * (disconnected with a token_invalidated error). One rule for the Messages page, the automatic-message
 * readiness and the automatic sender. No health report (null) means "no known problem".
 */
export function channelNeedsReconnect(channel: SsChannel, health: SsChannelHealth | null): boolean {
  return (health?.integrations ?? []).some(
    (i) =>
      i.connection_status === "disconnected" &&
      i.last_error === "token_invalidated" &&
      (i.id === channel.id || (i.channel_type.toLowerCase() === channel.channel_type.toLowerCase() && i.name === channel.name)),
  );
}
