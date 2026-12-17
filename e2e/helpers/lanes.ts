/**
 * Which specs must run alone, one after another ("serial" project), and which can share the machine with others
 * ("parallel" project). playwright.config.ts reads this list; nothing else does.
 *
 * Put a spec file here ONLY if it depends on state that every spec shares:
 *  - the fake SMS / WhatsApp providers (fakeProviders.reset / arm / calls / sms): one fake for the whole run
 *  - the shared outbound log, when the spec compares a count before and after (another spec's attempt would show up in it)
 *  - global tables (room_type, tags, shared settings) or exact global totals
 * Everything else seeds its own uniquely named agency and belongs in the parallel project (the default).
 */
export const SERIAL_SPECS: readonly string[] = [
  // The one fake SMS / WhatsApp provider is reset and armed by these.
  "integrations/automatic-messages.spec.ts",
  // Reconfigures the fake SendSeven's channels and health, and counts its calls.
  "integrations/integrations-page.spec.ts",
  "clients/staff-send-by.spec.ts",
  "pipeline/moves.spec.ts",
  // Compare the shared outbound log before and after, or count global messaging-config rows.
  "portal/login.spec.ts",
  "tickets/ticket-page.spec.ts",
  "safety/outbound-block.spec.ts",
  // Global reference data: renames and deletes of shared settings and tags.
  "settings/settings-roles.spec.ts",
  // Inserts into the global room_type table.
  "deals/quote-room-type.spec.ts",
  // Compares the shared outbound log and the one fake provider before and after a whole Bookings flow.
  "clients/bookings-tab-safety.spec.ts",
  // The Messages page: these reset and arm the one fake SMS / WhatsApp provider and count its calls.
  "messages/quote-message.spec.ts",
  "messages/quick-replies.spec.ts",
  "messages/auto-messages.spec.ts",
  "messages/new-auto-messages.spec.ts",
  "messages/safety.spec.ts",
  // Balance reminders that go out through the fake SendSeven: resets and reads the one fake.
  "balances/reminders-sent.spec.ts",
];

export const SERIAL_GLOBS: string[] = SERIAL_SPECS.map((f) => `**/${f}`);

/** How many specs run side by side in the parallel project. Override with E2E_WORKERS (1 = fully sequential). */
export function parallelWorkers(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.E2E_WORKERS ?? "", 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 12) : 4;
}
