/**
 * Helpers for the Messages page specs (e2e/messages). Setup only: agencies and settings are written through the app's own
 * endpoints or straight to the practice database; every assertion about the feature goes through the real screens and the
 * real endpoints, and every message goes to the loopback fakes (fake-providers.ts), never anywhere real.
 */
import "./test-db-env";
import { createHmac } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { dataOf, signIn } from "./deals";
import { BASE_URL, buildServerEnv } from "./env";
import { fakeProviders, FAKE_PROVIDERS_URL } from "./fake-providers";
import { expect } from "./fixtures";
import { connectFakeWhatsapp, trackMessagesOrg } from "./messaging";
import { queryRows, seedDealsAgency, seedHomeworker, seedMember, unique, type DealsAgency } from "./seed";

export const CHANNEL_ID = "fake-wa-channel";
export type MessagesTab = "templates" | "quote" | "updates" | "automatic";

export const API = {
  overview: "/api/v2/message-centre/overview",
  templates: "/api/v2/message-templates",
  quickReplies: "/api/v2/quick-replies",
  quoteMessage: "/api/v2/quote-message",
  autoMessages: "/api/v2/auto-messages",
} as const;

export interface MessagesAgency extends DealsAgency {
  managerEmail: string;
  managerId: string;
  smmEmail: string;
  homeworkerEmail: string;
  homeworkerId: string;
  homeworkerBranchId: string;
}

/**
 * An agency with an owner (org admin), a shop manager (branch manager), an agent, a social media manager and a homeworker,
 * a WhatsApp number on the fake, and its Messages tables registered for cleanup. Every call makes a uniquely named agency.
 */
export async function seedMessagesAgency(opts: { connect?: boolean; token?: string; webhookSecret?: string } = {}): Promise<MessagesAgency> {
  const agency = await seedDealsAgency();
  const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager", firstName: "Mia", lastName: "Manager" });
  const smm = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "social_media_manager" });
  const homeworker = await seedHomeworker(agency.orgId);
  trackMessagesOrg(agency.orgId);
  if (opts.connect !== false) await connectFakeWhatsapp(agency.orgId, { token: opts.token, webhookSecret: opts.webhookSecret });
  return { ...agency, managerEmail: manager.email, managerId: manager.id, smmEmail: smm.email, homeworkerEmail: homeworker.email, homeworkerId: homeworker.id, homeworkerBranchId: homeworker.branchId };
}

/** A name no other test can have used (the fake's template list is shared by every agency of a run). */
export function uniqueTemplateName(prefix = "e2e_tpl"): string {
  return `${prefix}_${unique("").toLowerCase().replace(/[^a-z0-9]/g, "")}`;
}

/** Signs in and opens the Messages page on a tab, waiting until that tab's own content is on screen. */
export async function openMessages(page: Page, email: string, tab: MessagesTab = "templates"): Promise<void> {
  await signIn(page, email);
  await page.goto(`/agency/messages?tab=${tab}`);
  await expect(page.getByTestId("message-centre-page")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId(`${tab}-tab`)).toBeVisible({ timeout: 30_000 });
}

export async function gotoTab(page: Page, name: string): Promise<void> {
  await page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
}

export interface TemplateItem {
  key: string;
  name: string;
  status: string;
  liveTemplateId: string | null;
  draftId: string | null;
  details: string[] | null;
  usedBy: string[];
  pendingChange: { draftId: string; state: string; name: string; body: string } | null;
}

export async function apiListTemplates(request: APIRequestContext): Promise<TemplateItem[]> {
  const data = await dataOf<{ items: TemplateItem[] }>(await request.get(`${API.templates}?channelId=${CHANNEL_ID}`));
  return data.items;
}

export async function apiTemplate(request: APIRequestContext, name: string): Promise<TemplateItem | undefined> {
  return (await apiListTemplates(request)).find((t) => t.name === name);
}

/**
 * A template that exists at "Meta" (the fake) as APPROVED and that Travana authored, so it knows what each {{n}} stands for.
 * Goes through the real endpoints: draft, send, the fake approves, the list reconciles it to live. Signed in as a manager.
 */
export async function apiApprovedTemplate(
  request: APIRequestContext,
  name: string,
  body: string,
  details: string[],
  opts: { category?: "UTILITY" | "MARKETING" } = {},
): Promise<TemplateItem> {
  const draft = await dataOf<TemplateItem>(
    await request.post(`${API.templates}/drafts`, {
      data: { channelId: CHANNEL_ID, name, category: opts.category ?? "UTILITY", header: null, body, footer: null, buttonText: null, details },
    }),
    201,
  );
  await dataOf(await request.post(`${API.templates}/drafts/${draft.draftId}/submit`));
  await fakeProviders.setTemplateStatus(name, "APPROVED");
  const live = await apiTemplate(request, name);
  expect(live?.status, `template ${name} after approval`).toBe("approved");
  return live as TemplateItem;
}

/** The loopback SendSeven answers the quote template chooser reads; the quote setting names a template saved straight into the row. */
export async function sentTextMessages(): Promise<{ text: string; meta?: { source?: string } }[]> {
  return (await fakeProviders.textMessages()) as { text: string; meta?: { source?: string } }[];
}

/** Everything the fake received for one SendSeven conversation id (plain texts only). */
export async function textsTo(conversationId: string): Promise<{ text: string; meta?: { source?: string } }[]> {
  return ((await fakeProviders.textMessages()) as { conversation_id?: string; text: string; meta?: { source?: string } }[]).filter((m) => m.conversation_id === conversationId);
}

export async function providerCallCount(): Promise<number> {
  return (await fakeProviders.calls()).filter((c) => c.method === "POST").length;
}

export async function setBranchOpeningHoursClosedNow(branchId: string): Promise<void> {
  // A one-minute window twelve hours away from now (UK time), every day: the shop is closed at this moment.
  const hour = (Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/London" }).format(new Date())) + 12) % 24;
  const hh = String(hour).padStart(2, "0");
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const hours = days.map((day) => ({ day, open: true, openTime: `${hh}:00`, closeTime: `${hh}:01` }));
  await queryRows(`update branches set opening_hours = $2::jsonb, bank_holidays_open = false where id = $1`, [branchId, JSON.stringify(hours)]);
}

/** A signed SendSeven webhook delivery for one inbound customer message (the same signing the real receiver checks). */
export async function postInboundWebhook(opts: {
  orgId: string;
  secret: string;
  conversationId: string;
  contactId: string;
  text: string;
  eventId?: string;
  channelId?: string;
}): Promise<number> {
  const event = {
    event_id: opts.eventId ?? `evt-${unique("w")}`,
    type: "message.received",
    data: {
      message: {
        id: `msg-${unique("m")}`,
        conversation_id: opts.conversationId,
        channel_id: opts.channelId ?? CHANNEL_ID,
        contact_id: opts.contactId,
        direction: "inbound",
        message_type: "text",
        text: opts.text,
        meta: null,
      },
      contact: { id: opts.contactId, name: "E2E Customer", phone: null, email: null },
    },
  };
  const raw = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = `sha256=${createHmac("sha256", opts.secret).update(`${timestamp}.${raw}`).digest("hex")}`;
  const res = await fetch(`${BASE_URL}/api/v2/sendseven-webhook/${opts.orgId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Sendseven-Signature": signature, "X-Sendseven-Timestamp": timestamp },
    body: raw,
  });
  return res.status;
}

/**
 * Points THIS process (the spec worker) at the loopback fakes, so a sweep or release run here sends exactly as the server
 * would: SendSeven through the agency's own base_url (the fake), text messages through the fake Connexa, links on the test site.
 * Refuses to go on if anything points outside this machine.
 */
export function pointWorkerAtFakes(): void {
  const env = buildServerEnv();
  for (const key of ["CONNEXA_BASE_URL", "CONNEXA_EMAIL", "CONNEXA_PASSWORD", "PUBLIC_BASE_URL", "EMAIL_PROVIDER", "EMAIL_ENCRYPTION_KEY"] as const) process.env[key] = env[key];
  if (!process.env.CONNEXA_BASE_URL?.startsWith(FAKE_PROVIDERS_URL)) throw new Error("The worker must only talk to the loopback fakes");
  delete process.env.RESEND_API_KEY;
}

/** Runs the 09:00 sweep (quote follow-up, welcome home, birthday) in this process. Only switched-on rules send. */
export async function runSweep(now: Date = new Date()): Promise<unknown> {
  pointWorkerAtFakes();
  const { runScheduledMessageSweep } = await import("../../server/v2/modules/auto-messages/scheduled/scheduled-messages.cron");
  return runScheduledMessageSweep(now);
}

/** Runs the 08:00 quiet-hours release in this process. */
export async function runRelease(now: Date = new Date()): Promise<unknown> {
  pointWorkerAtFakes();
  const mod = await import("../../server/v2/modules/auto-messages/quiet-hours/quiet-hours.release");
  const run = (mod as Record<string, unknown>).runQuietHoursRelease as (now?: Date) => Promise<unknown>;
  return run(now);
}
