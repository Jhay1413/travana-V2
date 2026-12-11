import type { DispatchInput } from "../../customer-messaging/customer-messaging.types";
import { HeldTableUnavailableError, quietHoursRepository } from "./quiet-hours.repository";
import { QUIET_HOURS_EXEMPT_PURPOSES, type HeldDispatchPayload, type HoldOutcome } from "./quiet-hours.types";
import { isQuietTime, nextQuietEnd } from "./quiet-hours.window";

// Quiet hours: when an agency switched them on, an AUTOMATIC customer message that would go out between 21:00 and 08:00
// UK is written to deferred_customer_messages instead (the release job sends it at 08:00). This is the only code that
// decides to hold. It is called once, at the top of dispatchCustomerMessage, and only that automatic path is gated:
// anything an agent sends by hand never reaches it.
//
// Nothing changes unless the switch is on: outside the window no query is made at all; inside it, a switch that is off,
// a missing settings table or an unreadable setting all mean "send exactly as before".

export function toHeldPayload(input: DispatchInput): HeldDispatchPayload {
  return {
    orgId: input.orgId,
    clientId: input.clientId,
    purpose: input.purpose,
    triggerSource: input.triggerSource,
    ...(input.channel ? { channel: input.channel } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
    // dedupeSince is dropped on purpose: at release the dedupe window is fresh, so every skip and dedupe runs again.
    context: {
      ...(input.context.bookingId ? { bookingId: input.context.bookingId } : {}),
      ...(input.context.triggerDaysBefore !== undefined ? { triggerDaysBefore: input.context.triggerDaysBefore } : {}),
    },
  };
}

/**
 * Should this automatic send be held until 08:00? `isSwitchedOn` is the message type's own on/off check: a message that is
 * switched off is never held (nothing was going to be sent). Never throws.
 */
async function holdIfQuiet(input: DispatchInput, isSwitchedOn: () => Promise<boolean>, now: Date = new Date()): Promise<HoldOutcome> {
  // The release job re-dispatches with the flag; the sign-in link and out-of-hours reply are exempt; an actor means a person asked for it.
  if (input.bypassQuietHours === true) return { kind: "pass" };
  if (QUIET_HOURS_EXEMPT_PURPOSES.has(input.purpose)) return { kind: "pass" };
  if (input.actorId) return { kind: "pass" };
  if (!isQuietTime(now)) return { kind: "pass" };

  let enabled: boolean;
  try {
    enabled = await quietHoursRepository.isEnabled(input.orgId);
  } catch (err) {
    console.error("[quiet-hours] could not read the quiet-hours setting; sending as before:", err);
    return { kind: "pass" };
  }
  if (!enabled) return { kind: "pass" };

  try {
    if (!(await isSwitchedOn())) return { kind: "pass" };
  } catch {
    return { kind: "pass" };
  }

  // The switch is on and it is night: from here nothing may be sent now. If the message cannot be held, it is dropped
  // (and logged as failed) rather than sent at night.
  const payload = toHeldPayload(input);
  try {
    const existing = await quietHoursRepository.findHeldDuplicate(payload);
    if (existing) return { kind: "held", releaseAt: existing.releaseAt, alreadyHeld: true };
    const releaseAt = nextQuietEnd(now);
    await quietHoursRepository.insertHeld(payload, releaseAt);
    return { kind: "held", releaseAt, alreadyHeld: false };
  } catch (err) {
    if (err instanceof HeldTableUnavailableError) console.error("[quiet-hours] deferred_customer_messages is not in the database; the message was not sent (quiet hours are on).");
    else console.error("[quiet-hours] could not hold the message; it was not sent (quiet hours are on):", err);
    return { kind: "failed" };
  }
}

export const quietHoursService = { holdIfQuiet };
