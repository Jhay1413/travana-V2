import type { WhatsappConnectionState, WhatsappNumber } from "../types";

export type BannerTone = "good" | "bad" | "warn" | "neutral";

export interface BannerAction {
  label: string;
  href: string;
}

export interface ConnectionBannerModel {
  tone: BannerTone;
  title: string;
  text: string;
  /** One chip per connected number (the number, or its name when there is no number). */
  chips: string[];
  action: BannerAction | null;
}

export const INTEGRATIONS_HREF = "/agency/integrations";

/** What the connection banner says for each connection state. */
export function connectionBannerModel(state: WhatsappConnectionState, numbers: readonly WhatsappNumber[]): ConnectionBannerModel {
  switch (state) {
    case "connected":
      return {
        tone: "good",
        title: "WhatsApp is connected",
        text: "Travana can send templates to Meta for review and send approved WhatsApp messages for you.",
        chips: numbers.map((n) => n.number ?? n.name),
        action: null,
      };
    case "needs_reconnect":
      return {
        tone: "bad",
        title: "WhatsApp needs reconnecting",
        text: "Until you reconnect, you can\u2019t send new templates for review and automatic WhatsApp messages are paused.",
        chips: [],
        action: { label: "Reconnect", href: INTEGRATIONS_HREF },
      };
    case "setup_incomplete":
      return {
        tone: "warn",
        title: "WhatsApp setup isn\u2019t finished",
        text: "Finish setting up your WhatsApp number on Integrations to send templates for review.",
        chips: [],
        action: { label: "Finish setup", href: INTEGRATIONS_HREF },
      };
    case "not_connected":
      return {
        tone: "neutral",
        title: "WhatsApp isn\u2019t connected",
        text: "Connect a WhatsApp number on Integrations to send templates and automatic WhatsApp messages.",
        chips: [],
        action: { label: "Connect WhatsApp", href: INTEGRATIONS_HREF },
      };
    case "unreachable":
      return {
        tone: "warn",
        title: "Couldn\u2019t check WhatsApp",
        text: "We couldn\u2019t reach the messaging service just now. Refresh in a moment to try again.",
        chips: [],
        action: null,
      };
    case "not_provisioned":
      return {
        tone: "neutral",
        title: "Messaging isn\u2019t set up yet",
        text: "Your messaging workspace is created shortly after sign-up. If this stays, contact support.",
        chips: [],
        action: null,
      };
  }
}
