import { isDepartureSweepEnabled } from "../sms/sms.schedule";
import type { AutoMessageKey } from "@shared/messages/message-centre.contract";
import type { AutoMessageDefinition } from "./auto-messages.types";

// The list of automatic messages shown on the Messages page. The five that already exist are built in below. The
// four newer ones (quote_follow_up, welcome_home, birthday, out_of_hours) start as PLACEHOLDERS (listed, off, cannot be
// switched on) and are replaced when their own package calls registerAutoMessage() with a real definition.

/** The order the page lists them in. */
export const AUTO_MESSAGE_KEYS = [
  "booking_confirmation",
  "portal_ready",
  "balance_reminder",
  "departure_reminder",
  "portal_sign_in",
  "quote_follow_up",
  "welcome_home",
  "birthday",
  "out_of_hours",
] as const satisfies readonly AutoMessageKey[];

/** The five messages that existed before the Messages page. Their on/off state falls back to the SMS row's active flag. */
export const BUILT_IN_KEYS = ["booking_confirmation", "portal_ready", "balance_reminder", "departure_reminder", "portal_sign_in"] as const satisfies readonly AutoMessageKey[];
/** The four added later; the only keys registerAutoMessage() accepts. */
export const REGISTERABLE_KEYS = ["quote_follow_up", "welcome_home", "birthday", "out_of_hours"] as const satisfies readonly AutoMessageKey[];
/** Built-in messages timed against the departure date; sent by the departure sweep. */
export const REMINDER_KEYS = ["balance_reminder", "departure_reminder"] as const satisfies readonly AutoMessageKey[];

export type BuiltInKey = (typeof BUILT_IN_KEYS)[number];
export type ReminderKey = (typeof REMINDER_KEYS)[number];
export type RegisterableKey = (typeof REGISTERABLE_KEYS)[number];

export const isBuiltInKey = (key: AutoMessageKey): key is BuiltInKey => (BUILT_IN_KEYS as readonly string[]).includes(key);
export const isReminderKey = (key: string): key is ReminderKey => (REMINDER_KEYS as readonly string[]).includes(key);

/** Coordinator defaults (not owner-confirmed). Easy to change here. */
export const REMINDER_DEFAULT_DAYS: Record<ReminderKey, number> = { balance_reminder: 14, departure_reminder: 3 };
export const REMINDER_MAX_DAYS = 365;

const departureSweep = (): boolean => isDepartureSweepEnabled(process.env);

const builtIns: AutoMessageDefinition[] = [
  {
    key: "booking_confirmation",
    name: "Booking confirmation",
    delivery: "template",
    timing: () => ({ kind: "event", text: "When a booking is created" }),
    days: null,
    available: true,
  },
  {
    key: "portal_ready",
    name: "Customer Hub ready",
    delivery: "template",
    timing: () => ({ kind: "event", text: "When the client's Customer Hub is ready" }),
    days: null,
    available: true,
  },
  {
    key: "balance_reminder",
    name: "Balance reminder",
    delivery: "template",
    timing: (days) => ({ kind: "days_before", days: days ?? REMINDER_DEFAULT_DAYS.balance_reminder, anchor: "departure" }),
    days: { min: 0, max: REMINDER_MAX_DAYS, default: REMINDER_DEFAULT_DAYS.balance_reminder },
    available: true,
    isSchedulerEnabled: departureSweep,
  },
  {
    key: "departure_reminder",
    name: "Departure reminder",
    delivery: "template",
    timing: (days) => ({ kind: "days_before", days: days ?? REMINDER_DEFAULT_DAYS.departure_reminder, anchor: "departure" }),
    days: { min: 0, max: REMINDER_MAX_DAYS, default: REMINDER_DEFAULT_DAYS.departure_reminder },
    available: true,
    isSchedulerEnabled: departureSweep,
  },
  {
    key: "portal_sign_in",
    name: "Sign-in link",
    delivery: "template",
    timing: () => ({ kind: "event", text: "When a client asks for a sign-in link" }),
    days: null,
    available: true,
  },
];

/** Placeholders for the four newer messages: listed and off, cannot be switched on until their package registers. */
const placeholders: AutoMessageDefinition[] = [
  { key: "quote_follow_up", name: "Quote follow-up", delivery: "template", timing: (d) => ({ kind: "days_after", days: d ?? 3, anchor: "quote_sent" }), days: { min: 1, max: 30, default: 3 }, available: false },
  { key: "welcome_home", name: "Welcome home", delivery: "template", timing: (d) => ({ kind: "days_after", days: d ?? 2, anchor: "return" }), days: { min: 0, max: 14, default: 2 }, available: false },
  { key: "birthday", name: "Birthday wishes", delivery: "template", timing: () => ({ kind: "on_date", anchor: "birthday" }), days: null, available: false },
  { key: "out_of_hours", name: "Out-of-hours reply", delivery: "text", timing: () => ({ kind: "event", text: "When a client messages while the shop is closed" }), days: null, available: false },
];

const definitions = new Map<AutoMessageKey, AutoMessageDefinition>([...builtIns, ...placeholders].map((d) => [d.key, d]));

/**
 * Replaces the placeholder of one of the four newer messages with its real definition. Call it once, at module load,
 * from a file that the server imports at start-up (for example the package's sweep starter). A later call for the same
 * key replaces the earlier one. Built-in keys cannot be registered.
 */
export function registerAutoMessage(definition: AutoMessageDefinition): void {
  if (!(REGISTERABLE_KEYS as readonly string[]).includes(definition.key)) {
    throw new Error(`auto-messages: ${definition.key} is built in and cannot be registered`);
  }
  definitions.set(definition.key, definition);
}

export function getAutoMessageDefinition(key: AutoMessageKey): AutoMessageDefinition {
  const found = definitions.get(key);
  if (!found) throw new Error(`auto-messages: no definition for ${key}`);
  return found;
}

/** Every definition in page order. */
export function listAutoMessageDefinitions(): AutoMessageDefinition[] {
  return AUTO_MESSAGE_KEYS.map(getAutoMessageDefinition);
}

/** Test helper: puts a placeholder back. */
export function resetRegisteredAutoMessages(): void {
  for (const p of placeholders) definitions.set(p.key, p);
}
