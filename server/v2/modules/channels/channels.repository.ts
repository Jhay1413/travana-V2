import { AppError } from "../../utils/error-handler";
import { isSendSevenConfigured, sendSevenRequest } from "../../utils/sendseven";
import type {
  ConnectTokenCreate,
  ConnectTokenResponse,
  DelegateConnectCreate,
  DelegateConnectResponse,
  SsChannel,
  SsChannelHealth,
  SsChannelTypes,
} from "./channels.types";

// Repository: proxies channel operations to SendSeven using the CALLER'S OWN
// org token (resolved by the sendSevenContext middleware). Connecting a channel
// requires the org's SendSeven workspace to be provisioned first (by a platform
// admin), so the connect/disconnect ops error clearly when it isn't.

// What can be connected, answered when the org has no workspace to ask.
const DEFAULT_TYPES: SsChannelTypes = {
  available: ["whatsapp", "messenger", "instagram", "telegram"],
  coming_soon: ["gmail"],
  all_types: [
    { value: "whatsapp", display_name: "WhatsApp", is_available: true },
    { value: "messenger", display_name: "Messenger", is_available: true },
    { value: "instagram", display_name: "Instagram", is_available: true },
    { value: "telegram", display_name: "Telegram", is_available: true },
    { value: "gmail", display_name: "Gmail", is_available: false },
  ],
};

function notConnected(): AppError {
  return new AppError(
    "SendSeven isn't connected for this organisation yet. Ask your platform admin to add the workspace token first.",
    400,
  );
}

export const channelsRepository = {
  isConfigured(): boolean {
    return isSendSevenConfigured();
  },

  listChannels(forCompose?: boolean): Promise<SsChannel[]> {
    if (!isSendSevenConfigured()) return Promise.resolve([]);
    return sendSevenRequest("GET", "/channels", { query: { for_compose: forCompose } });
  },

  channelTypes(): Promise<SsChannelTypes> {
    if (!isSendSevenConfigured()) return Promise.resolve(DEFAULT_TYPES);
    return sendSevenRequest("GET", "/channels/types", {});
  },

  createConnectToken(body: ConnectTokenCreate): Promise<ConnectTokenResponse> {
    if (!isSendSevenConfigured()) return Promise.reject(notConnected());
    return sendSevenRequest("POST", "/channel-connect-tokens", { body });
  },

  channelHealth(): Promise<SsChannelHealth> {
    if (!isSendSevenConfigured()) return Promise.resolve({ has_errors: false, error_count: 0, integrations: [] });
    return sendSevenRequest("GET", "/channels/health", {});
  },

  delegateConnect(body: DelegateConnectCreate): Promise<DelegateConnectResponse> {
    if (!isSendSevenConfigured()) return Promise.reject(notConnected());
    return sendSevenRequest("POST", "/channel-connect-tokens/delegate", { body });
  },

  deleteChannel(id: string): Promise<unknown> {
    if (!isSendSevenConfigured()) return Promise.reject(notConnected());
    return sendSevenRequest("DELETE", `/channels/${encodeURIComponent(id)}`, {});
  },

  whatsappStatus(id: string): Promise<unknown> {
    return sendSevenRequest("GET", `/whatsapp/channels/${encodeURIComponent(id)}/account-status`, {});
  },
};
