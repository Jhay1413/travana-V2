import type { MessageCentreOverview, WhatsappConnectionState } from "../types";

export type TileTone = "amber" | "good" | "bad" | "plain";

export interface HeroTile {
  label: string;
  value: string;
  sub: string;
  tone: TileTone;
}

export const DASH = "\u2014";

const CONNECTION_VALUE: Record<WhatsappConnectionState, string> = {
  connected: "Connected",
  needs_reconnect: "Needs reconnecting",
  setup_incomplete: "Setup incomplete",
  not_connected: "Not connected",
  unreachable: "Can't check",
  not_provisioned: "Not set up",
};

const CONNECTION_TONE: Record<WhatsappConnectionState, TileTone> = {
  connected: "good",
  needs_reconnect: "bad",
  setup_incomplete: "amber",
  not_connected: "bad",
  unreachable: "plain",
  not_provisioned: "plain",
};

const CONNECTION_SUB: Record<WhatsappConnectionState, string> = {
  connected: "Templates can be sent for review",
  needs_reconnect: "Reconnect to send templates",
  setup_incomplete: "Finish setting up your number",
  not_connected: "Connect a number to send templates",
  unreachable: "Try again in a moment",
  not_provisioned: "Messaging isn't set up yet",
};

/** Sub-line of the "Automatic messages on" tile. */
export function quietHoursText(quietHours: boolean): string {
  return quietHours ? "Quiet hours 9pm to 8am" : "Sending at any time";
}

/** The four tiles in the hero. With no overview (loading, error, endpoint not built yet) every value is a dash. */
export function buildHeroTiles(overview: MessageCentreOverview | undefined): HeroTile[] {
  if (!overview) {
    return [
      { label: "WhatsApp templates approved", value: DASH, sub: "", tone: "amber" },
      { label: "WhatsApp connection", value: DASH, sub: "", tone: "plain" },
      { label: "Automatic messages on", value: DASH, sub: "", tone: "plain" },
      { label: "Sent this month", value: DASH, sub: "", tone: "plain" },
    ];
  }
  const { templates, connection, automatic, sentThisMonth } = overview;
  return [
    {
      label: "WhatsApp templates approved",
      value: templates ? `${templates.approved} of ${templates.total}` : DASH,
      sub: templates ? `${templates.pending} waiting for Meta \u00b7 ${templates.rejected} rejected` : "",
      tone: "amber",
    },
    {
      label: "WhatsApp connection",
      value: CONNECTION_VALUE[connection.state],
      sub: CONNECTION_SUB[connection.state],
      tone: CONNECTION_TONE[connection.state],
    },
    {
      label: "Automatic messages on",
      value: `${automatic.on} of ${automatic.total}`,
      sub: quietHoursText(automatic.quietHours),
      tone: "plain",
    },
    { label: "Sent this month", value: sentThisMonth.toLocaleString("en-GB"), sub: "", tone: "plain" },
  ];
}
