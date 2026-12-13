import { channelLabel } from "./channel-status";

/** The words and colours the Integrations page shows for each channel type (from the design). */

export const CHANNEL_SUB = "Messaging apps";

export interface ChannelCopy {
  /** Tile colour. */
  colour: string;
  description: string;
  /** "Travana will be able to:" for a channel that is not connected yet. Only what the inbox and quote sending really do. */
  scopes: string[];
}

const COPY: Record<string, ChannelCopy> = {
  whatsapp: {
    colour: "#047857",
    description: "Chat with clients on WhatsApp and send automatic reminders. Every chat is saved against the client.",
    scopes: ["Two-way chats", "Balance reminders", "Departure reminders", "Send quote links"],
  },
  messenger: {
    colour: "#1D4ED8",
    description: "Answer messages sent to your Facebook page from Travana.",
    scopes: ["Two-way chats", "Messages from your Facebook page"],
  },
  instagram: {
    colour: "#BE185D",
    description: "Reply to Instagram direct messages from Travana.",
    scopes: ["Direct messages"],
  },
  telegram: {
    colour: "#0E7490",
    description: "Chat with clients who prefer Telegram, through your own Telegram bot.",
    scopes: ["Two-way chats"],
  },
};

const FALLBACK: ChannelCopy = { colour: "#4B5563", description: "Messages from this channel arrive in the inbox.", scopes: ["Two-way chats"] };

export function channelCopy(type: string): ChannelCopy {
  return COPY[type.toLowerCase()] ?? FALLBACK;
}

/** The scope lines that are automatic messages: on WhatsApp the detail panel shows the real messages instead. */
export const AUTOMATIC_SCOPES: ReadonlySet<string> = new Set(["Balance reminders", "Departure reminders"]);

const OAUTH_NOTE = "You'll finish connecting on a secure page in a new window and pick the account to connect. Travana never sees your password.";
const TELEGRAM_NOTE = "You'll finish connecting on a secure page in a new window. Travana never sees your bot token.";

/** The note above the Connect button: Telegram uses a bot token, the others sign in to an account. */
export function connectNote(type: string): string {
  return type.toLowerCase() === "telegram" ? TELEGRAM_NOTE : OAUTH_NOTE;
}

/** "WhatsApp" -> "WH", "Facebook Messenger" -> "FM" (the design's rule). */
export function initialsOf(name: string): string {
  const words = name.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean);
  if (words.length === 0) return "?";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function channelInitials(type: string): string {
  return initialsOf(channelLabel(type));
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
