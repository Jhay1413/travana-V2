import { registerAutoMessage } from "../auto-messages.registry";
import { checkDetailsReady } from "./scheduled-messages-readiness.service";
import { upcomingFor } from "./scheduled-messages.service";
import { SCHEDULED_DAYS } from "./scheduled-messages.types";

// Replaces the placeholders of the three scheduled messages with their real definitions. Imported by
// scheduled-messages.cron.ts, which the server's boot file loads, so the Messages page lists them as available.
// They stay OFF until an agency switches them on; that switch is the only on/off control.

export function registerScheduledMessages(): void {
  registerAutoMessage({
    key: "quote_follow_up",
    name: "Quote follow-up",
    delivery: "template",
    timing: (days) => ({ kind: "days_after", days: days ?? SCHEDULED_DAYS.quote_follow_up.default, anchor: "quote_sent" }),
    days: { ...SCHEDULED_DAYS.quote_follow_up },
    available: true,
    checkReady: (ctx) => checkDetailsReady("quote_follow_up", ctx.rule),
    upcoming: (ctx) => upcomingFor("quote_follow_up", ctx),
  });
  registerAutoMessage({
    key: "welcome_home",
    name: "Welcome home",
    delivery: "template",
    timing: (days) => ({ kind: "days_after", days: days ?? SCHEDULED_DAYS.welcome_home.default, anchor: "return" }),
    days: { ...SCHEDULED_DAYS.welcome_home },
    available: true,
    checkReady: (ctx) => checkDetailsReady("welcome_home", ctx.rule),
    upcoming: (ctx) => upcomingFor("welcome_home", ctx),
  });
  registerAutoMessage({
    key: "birthday",
    name: "Birthday wishes",
    delivery: "template",
    timing: () => ({ kind: "on_date", anchor: "birthday" }),
    days: null,
    available: true,
    checkReady: (ctx) => checkDetailsReady("birthday", ctx.rule),
    upcoming: (ctx) => upcomingFor("birthday", ctx),
  });
}

registerScheduledMessages();
