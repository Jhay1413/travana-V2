import type { MessageDetailKey } from "./message-centre.contract";

/** Every detail a message can carry, in the order the chips are shown. */
export const DETAIL_KEYS: readonly MessageDetailKey[] = [
  "first_name", "destination", "departure_date", "quote_valid_until", "days_to_go",
  "agent_name", "agency_name", "shop_phone", "quote_link", "portal_link",
  "sign_in_link", "booking_reference", "balance_amount", "balance_due_date",
];

/** Plain-words label shown to staff (`{First name}`); never the internal key. */
export const DETAIL_LABELS: Record<MessageDetailKey, string> = {
  first_name: "First name",
  destination: "Destination",
  departure_date: "Departure date",
  quote_valid_until: "Quote valid until",
  days_to_go: "Days to go",
  agent_name: "Agent name",
  agency_name: "Agency name",
  shop_phone: "Shop phone",
  quote_link: "Quote link",
  portal_link: "Customer Hub link",
  sign_in_link: "Sign-in link",
  booking_reference: "Booking reference",
  balance_amount: "Amount still to pay",
  balance_due_date: "Balance due date",
};

/** Example values for previews and for the examples Meta needs when a template is submitted. */
export const SAMPLE_VALUES: Record<MessageDetailKey, string> = {
  first_name: "Sarah",
  destination: "Tenerife",
  departure_date: "14 March 2027",
  quote_valid_until: "21 December 2026",
  days_to_go: "30",
  agent_name: "James",
  agency_name: "Sunny Travel",
  shop_phone: "01234 567890",
  quote_link: "https://example.com/q/AbC123",
  portal_link: "https://example.com/hub",
  sign_in_link: "https://example.com/hub/sign-in",
  booking_reference: "HAY-1234567",
  balance_amount: "£850",
  balance_due_date: "14 March 2027",
};

export const isMessageDetailKey = (value: string): value is MessageDetailKey =>
  (DETAIL_KEYS as readonly string[]).includes(value);

// GSM 03.38 default alphabet plus the extension table (each extension char costs two septets but is still GSM-safe).
const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENSION = "^{}\\[~]|€\f";
const GSM_CHARS = new Set<string>([...GSM_BASIC, ...GSM_EXTENSION]);

/** True when every character can be sent in a plain (non-Unicode) text message. */
export const isGsmSafe = (text: string): boolean => {
  for (const ch of text) {
    if (!GSM_CHARS.has(ch)) return false;
  }
  return true;
};
