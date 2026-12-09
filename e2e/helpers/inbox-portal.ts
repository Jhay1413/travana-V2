/**
 * Helpers for the Inbox "Portal" channel specs (customer-portal chats listed in the staff Inbox). Setup only: rows are
 * written straight to the practice database and the customer is signed in through the portal's own endpoint; every
 * assertion goes through the real screens.
 */
import "./test-db-env";
import bcrypt from "bcryptjs";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { makeClient } from "../../server/v2/test/factories";
import { installBrowserGuard } from "./browser-guard";
import { expect } from "./fixtures";
import { PORTAL_PHONE, PORTAL_PIN, addInterest, startSignedIn, type PortalSetup } from "./portal";
import { queryRows, randomIp, unique, type SeededAgency } from "./seed";

export interface PortalCustomerOptions {
  firstName?: string;
  /** A fixed surname; otherwise a unique one so two customers never look alike. */
  surname?: string;
}

/** A portal-ready customer (PIN 4821) who belongs to an EXISTING agency, so that agency's staff see their chat in the Inbox. */
export async function seedPortalCustomerInAgency(agency: Pick<SeededAgency, "orgId" | "orgName">, opts: PortalCustomerOptions = {}): Promise<PortalSetup & { displayName: string }> {
  const tag = unique("pc").toLowerCase().replace(/[^a-z0-9]/g, "");
  const [org] = await queryRows<{ slug: string }>("select slug from organization where id = $1", [agency.orgId]);
  const firstName = opts.firstName ?? "Pat";
  const surename = opts.surname ?? `Portal${tag}`;
  const email = `cust-${tag}@e2e.test`;
  const client = await makeClient({
    firstName,
    surename,
    email,
    phoneNumber: PORTAL_PHONE,
    orgId: agency.orgId,
    portalPin: await bcrypt.hash(PORTAL_PIN, 4),
    mustChangePin: false,
  });
  await addInterest(client.id);
  return {
    orgId: agency.orgId,
    slug: org.slug,
    orgName: agency.orgName,
    clientId: client.id,
    email,
    pin: PORTAL_PIN,
    tagName: "",
    displayName: `${firstName} ${surename}`,
  };
}

export interface CustomerDevice {
  page: Page;
  context: BrowserContext;
  /** Types in the portal's chat box and sends; resolves once the message shows in the customer's own chat. */
  send(text: string): Promise<void>;
  close(): Promise<void>;
}

/** The customer on their own device: a separate browser context (own storage and cookies), signed in, on /portal/messages. */
export async function openCustomerDevice(browser: Browser, baseURL: string | undefined, customer: PortalSetup): Promise<CustomerDevice> {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  await installBrowserGuard(context);
  const page = await context.newPage();
  await startSignedIn(page, customer);
  await page.goto("/portal/messages");
  await expect(page.getByTestId("portal-messages")).toBeVisible();
  return {
    page,
    context,
    send: async (text: string) => {
      await page.getByTestId("input-message").fill(text);
      await page.getByTestId("button-send-message").click();
      await expect(page.getByTestId("message-log")).toContainText(text);
    },
    close: () => context.close(),
  };
}

export interface PortalIdWatch {
  /** Every request that sent a `portal:` id to /api/v2/conversations or /api/v2/messages (path, query or body). Must stay empty. */
  leaks: string[];
  /** The portal endpoint calls made (method + path), to prove the Inbox did talk to /api/v2/portal-conversations. */
  portalCalls: string[];
}

/** Records, through request interception, any use of a portal id on the SendSeven-backed endpoints. */
export function watchPortalIds(page: Page): PortalIdWatch {
  const watch: PortalIdWatch = { leaks: [], portalCalls: [] };
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/api/v2/portal-conversations")) {
      watch.portalCalls.push(`${req.method()} ${decodeURIComponent(path)}`);
      return;
    }
    if (!/^\/api\/v2\/(conversations|messages)(\/|$)/.test(path)) return;
    const haystack = `${decodeURIComponent(req.url())} ${decodeURIComponent(req.postData() ?? "")}`;
    if (haystack.includes("portal:")) watch.leaks.push(`${req.method()} ${req.url()} ${req.postData() ?? ""}`);
  });
  return watch;
}

/** The Inbox row of a portal conversation. */
export function portalRow(page: Page, clientId: string) {
  return page.getByTestId(`conversation-row-portal:${clientId}`);
}

/** The Live Chat conversation the bridge made for a customer's portal chat (what an old /chat?conversation=<id> link holds). */
export async function liveChatConversationId(clientId: string): Promise<string> {
  const find = () => queryRows<{ id: string }>("select id from chat_conversations where portal_client_id = $1", [clientId]);
  // The message row is saved first and the bridge makes the Live Chat conversation a moment later, so wait for it.
  await expect.poll(async () => (await find()).length, { message: "the bridge keeps one Live Chat conversation per portal customer" }).toBe(1);
  return (await find())[0].id;
}

/** Switches the list tab (Open / Snoozed / Done). */
export async function openTab(page: Page, name: "Open" | "Snoozed" | "Done"): Promise<void> {
  await page.getByTestId("inbox-list-pane").getByRole("radio", { name: new RegExp(`^${name}`) }).click();
}
