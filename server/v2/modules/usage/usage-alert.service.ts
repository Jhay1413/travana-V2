/**
 * Usage alert emails: tells an agency's owners when a month's usage reaches 80% of an allowance, and when it goes over.
 * Once per metric per London month for each of the two. Nothing is capped or billed; the emails say so.
 */
import { USAGE_METRICS, type UsageAlertSettings, type UsageMetric } from "@shared/usage/usage.contract";
import { getEmailProvider } from "../../../services/email-provider";
import { escapeHtml } from "../../utils/escape-html";
import { isProductionRuntime, resolveLinkBase } from "../../utils/link-base";
import { ukMonthEnd, ukMonthName, ukStartOfMonth } from "../../utils/london-dates";
import { getPublicBaseUrl } from "../../utils/public-url";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { userRepository } from "../user/user.repository";
import { extraPence, usageReportService, type CurrentMetricUsage, type CurrentUsage } from "./usage-report.service";
import { usageEventRepository } from "./usage-event.repository";
import { usageAlertSettingsRepository } from "./usage-alert-settings.repository";
import { usageAlertRepository } from "./usage-alert.repository";
import type { UsageAlertClaim, UsageAlertKind } from "./usage.types";

const NOUNS: Record<UsageMetric, string> = {
  whatsapp: "WhatsApp messages",
  sms: "text messages",
  social: "social posts",
  scrape: "deal scrapes",
};

export interface UsageAlertSummary {
  orgsChecked: number;
  /** Alerts (one per org, metric and kind) that reached at least one owner. */
  sent: number;
  failed: number;
}

const money = (pence: number): string => (pence < 100 ? `${pence}p` : `£${(pence / 100).toFixed(2)}`);

/** Which alerts the figures have reached. Whole numbers only, so exactly 80% counts and exactly the allowance is not over. */
export function crossedThresholds(used: number, allowance: number | null): { warn80: boolean; over: boolean } {
  if (allowance === null || allowance < 0) return { warn80: false, over: false };
  // Nothing included: any use is over (as the page shows it), and there is no 80% to warn about.
  if (allowance === 0) return { warn80: false, over: used > 0 };
  return { warn80: used * 5 >= allowance * 4, over: used > allowance };
}

export interface AlertEmailInput {
  metric: UsageMetric;
  kind: UsageAlertKind;
  figure: CurrentMetricUsage & { allowance: number };
  daysLeft: number;
  monthName: string;
  url: string;
}

export function buildUsageAlertEmail({ metric, kind, figure, daysLeft, monthName, url }: AlertEmailInput) {
  const noun = NOUNS[metric];
  const { used, allowance, pricePence } = figure;
  // The 80% email also goes to an agency already past the allowance when its "over" switch is off.
  const reached = used > allowance ? "over 80%" : "80%";
  const subject = kind === "over" ? `You've gone over your ${noun} allowance` : `You've used ${reached} of your ${noun} this month`;
  const left = daysLeft === 0 ? `Today is the last day of ${monthName}.` : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left in ${monthName}.`;
  const lines = [`${subject}.`, `Used so far in ${monthName}: ${used} of ${allowance} ${noun}.`, left];
  if (pricePence !== null) {
    lines.push(
      used > allowance
        ? `Estimated extra so far: ${money(extraPence(used, allowance, pricePence) ?? 0)} (${used - allowance} over at ${money(pricePence)} each). This is an estimate only, not billed.`
        : `Anything over your allowance is estimated at ${money(pricePence)} each. This is an estimate only, not billed.`,
    );
  }
  lines.push("Nothing is billed for this and nothing is stopped.");

  const text = `${lines.join("\n\n")}\n\nSee your monthly usage: ${url}`;
  const html = `
    ${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n    ")}
    <p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px">See your monthly usage</a></p>
  `;
  return { subject, text, html };
}

function usageUrl(): string {
  const base = resolveLinkBase({ configured: getPublicBaseUrl(), requestOrigin: null, isProduction: isProductionRuntime() });
  return `${base}/agency/usage`;
}

/** The agency's owners' email addresses; banned users are left out by the owner lookup. */
async function ownerEmails(orgId: string): Promise<string[]> {
  const ids = await isellSettingsRepository.listOwnerUserIds(orgId);
  const users = await Promise.all(ids.map((id) => userRepository.findById(id)));
  return [...new Set(users.map((u) => u?.email).filter((email): email is string => Boolean(email)))];
}

/** True when at least one owner got it. One failing address never stops the others. */
async function deliver(to: string[], email: { subject: string; text: string; html: string }): Promise<boolean> {
  let delivered = false;
  for (const address of to) {
    try {
      await getEmailProvider().send({ to: address, ...email });
      delivered = true;
    } catch (err) {
      console.error("[usage-alerts] email failed:", err instanceof Error ? err.message : "unknown error");
    }
  }
  return delivered;
}

/**
 * The claim rows to send one alert, or null when there is nothing to send. Crossing both at once sends only "over" and
 * claims "warn80" too, so the 80% email never follows it. `claimed` is what to give back if the send fails.
 */
async function claimAlert(
  base: Omit<UsageAlertClaim, "kind">,
  crossed: { warn80: boolean; over: boolean },
  settings: UsageAlertSettings,
): Promise<{ kind: UsageAlertKind; claimed: UsageAlertClaim[] } | null> {
  if (crossed.over && settings.emailWhenOver) {
    const over: UsageAlertClaim = { ...base, kind: "over" };
    if (!(await usageAlertRepository.claim(over))) return null;
    const warn: UsageAlertClaim = { ...base, kind: "warn80" };
    return { kind: "over", claimed: (await usageAlertRepository.claim(warn)) ? [over, warn] : [over] };
  }
  if (crossed.warn80 && settings.emailAt80) {
    const warn: UsageAlertClaim = { ...base, kind: "warn80" };
    return (await usageAlertRepository.claim(warn)) ? { kind: "warn80", claimed: [warn] } : null;
  }
  return null;
}

async function alertOrg(orgId: string, settings: UsageAlertSettings, now: Date, summary: UsageAlertSummary): Promise<void> {
  const usage: CurrentUsage = await usageReportService.getCurrentUsage(orgId, now);
  let recipients: string[] | null = null;

  for (const metric of USAGE_METRICS) {
    const figure = usage.metrics[metric];
    const { allowance } = figure;
    const crossed = crossedThresholds(figure.used, allowance);
    const wanted = (crossed.over && settings.emailWhenOver) || (crossed.warn80 && settings.emailAt80);
    if (!wanted || allowance === null) continue;

    // Looked up before claiming: with nobody to tell, nothing is marked as sent.
    recipients ??= await ownerEmails(orgId);
    if (recipients.length === 0) return;

    const alert = await claimAlert({ orgId, metric, periodStart: `${usage.month}-01` }, crossed, settings);
    if (!alert) continue;

    let delivered = false;
    try {
      const email = buildUsageAlertEmail({
        metric,
        kind: alert.kind,
        figure: { ...figure, allowance },
        daysLeft: usage.daysInMonth - usage.day,
        monthName: ukMonthName(now),
        url: usageUrl(),
      });
      delivered = await deliver(recipients, email);
    } finally {
      if (!delivered) {
        for (const claim of alert.claimed) await usageAlertRepository.release(claim);
      }
    }
    if (delivered) summary.sent += 1;
    else summary.failed += 1;
  }
}

export const usageAlertService = {
  /** One pass over every agency with usage this London month. One agency failing never stops the rest. */
  async run(now: Date = new Date()): Promise<UsageAlertSummary> {
    const orgIds = await usageEventRepository.listOrgIds({ from: ukStartOfMonth(now), to: ukMonthEnd(now) });
    const rows = await usageAlertSettingsRepository.findByOrgIds(orgIds);
    const saved = new Map(rows.map((r) => [r.orgId, r]));
    const summary: UsageAlertSummary = { orgsChecked: 0, sent: 0, failed: 0 };

    for (const orgId of orgIds) {
      const row = saved.get(orgId);
      const settings = { emailAt80: row?.emailAt80 ?? true, emailWhenOver: row?.emailWhenOver ?? true };
      if (!settings.emailAt80 && !settings.emailWhenOver) continue;
      summary.orgsChecked += 1;
      try {
        await alertOrg(orgId, settings, now, summary);
      } catch (err) {
        console.error(`[usage-alerts] org ${orgId} failed:`, err);
        summary.failed += 1;
      }
    }
    return summary;
  },
};
