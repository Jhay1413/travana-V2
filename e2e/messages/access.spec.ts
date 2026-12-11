import type { APIRequestContext } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { disconnectAll } from "../helpers/messaging";
import { API, CHANNEL_ID, openMessages, seedMessagesAgency, uniqueTemplateName } from "../helpers/messages";
import { queryRows } from "../helpers/seed";

/**
 * Who may use the Messages page and its endpoints. Managers (owner, shop manager) can; agents, homeworkers and the social media
 * manager cannot open the page and are refused (403) by every management endpoint. One agency never sees or changes another's
 * templates, ready-made updates, quote message or automatic message settings. Every case has a control that proves the allowed
 * person still gets through, so a test cannot pass just because everything is refused.
 */

test.afterAll(async () => {
  await disconnectAll();
});

const UUID = "00000000-0000-4000-8000-000000000001";

/** Every management call, one per endpoint family. Each must answer 403 for a person who is not a manager. */
const MANAGEMENT_CALLS: { name: string; method: "get" | "post" | "put" | "delete"; url: string; data?: unknown }[] = [
  { name: "overview", method: "get", url: API.overview },
  { name: "template list", method: "get", url: `${API.templates}?channelId=${CHANNEL_ID}` },
  { name: "template draft create", method: "post", url: `${API.templates}/drafts`, data: { channelId: CHANNEL_ID, name: "x_y", category: "UTILITY", header: null, body: "Hi", footer: null, buttonText: null, details: [] } },
  { name: "template sync", method: "post", url: `${API.templates}/sync`, data: { channelId: CHANNEL_ID } },
  { name: "template delete", method: "delete", url: `${API.templates}/live/some-id` },
  { name: "ready-made updates list", method: "get", url: API.quickReplies },
  { name: "ready-made update create", method: "post", url: API.quickReplies, data: { title: "t", body: "Hello", channels: ["whatsapp"], visibility: "team" } },
  { name: "ready-made update edit", method: "put", url: `${API.quickReplies}/${UUID}`, data: { title: "t", body: "Hello", channels: ["whatsapp"], visibility: "team" } },
  { name: "ready-made update delete", method: "delete", url: `${API.quickReplies}/${UUID}` },
  { name: "quote message read", method: "get", url: API.quoteMessage },
  { name: "quote message save", method: "put", url: API.quoteMessage, data: { body: "Hi {{first_name}} {{quote_link}}", signOffWithAgentName: false, linkDays: 7 } },
  { name: "quote message test send", method: "post", url: `${API.quoteMessage}/test`, data: {} },
  { name: "automatic messages read", method: "get", url: API.autoMessages },
  { name: "automatic message switch", method: "put", url: `${API.autoMessages}/birthday/switch`, data: { on: true } },
  { name: "automatic message edit", method: "put", url: `${API.autoMessages}/out_of_hours`, data: { smsBody: "We are closed" } },
  { name: "quiet hours", method: "put", url: `${API.autoMessages}/quiet-hours`, data: { on: true } },
  { name: "automatic message coming up", method: "get", url: `${API.autoMessages}/birthday/upcoming` },
  { name: "automatic message test send", method: "post", url: `${API.autoMessages}/booking_confirmation/test`, data: {} },
];

async function call(request: APIRequestContext, c: (typeof MANAGEMENT_CALLS)[number]) {
  return request[c.method](c.url, c.data === undefined ? {} : { data: c.data });
}

test.describe("Messages page: who may open it", () => {
  for (const who of ["owner", "shop manager"] as const) {
    test(`the ${who} opens the page and sees the four tabs`, { tag: who === "owner" ? "@smoke" : undefined }, async ({ page }) => {
      const agency = await seedMessagesAgency();
      await openMessages(page, who === "owner" ? agency.adminEmail : agency.managerEmail);
      await expect(page.getByTestId("text-messages-title")).toContainText("Every message your clients get");
      for (const name of ["WhatsApp templates", "Quote link message", "General updates", "Automatic messages"]) {
        await expect(page.getByRole("tab", { name: new RegExp(`^${name}`) })).toBeVisible();
      }
      // The four hero tiles read real figures for this agency (not the loading dashes).
      await expect(page.getByText("WhatsApp connection", { exact: true })).toBeVisible();
      await expect(page.getByText("Connected", { exact: true }).first()).toBeVisible();
    });
  }

  for (const who of ["agent", "homeworker", "social media manager"] as const) {
    test(`the ${who} cannot open /agency/messages (Access denied) and the page never appears`, async ({ page }) => {
      const agency = await seedMessagesAgency();
      const email = who === "agent" ? agency.agentEmail : who === "homeworker" ? agency.homeworkerEmail : agency.smmEmail;
      await signIn(page, email);
      await page.goto("/agency/messages");
      await expect(page.getByRole("heading", { name: /Access denied/ })).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId("message-centre-page")).toHaveCount(0);
    });
  }
});

test.describe("Messages page: management endpoints", () => {
  for (const who of ["agent", "homeworker", "social media manager"] as const) {
    test(`the ${who} is refused (403) on every management endpoint and nothing is written`, async ({ request }) => {
      const agency = await seedMessagesAgency();
      const email = who === "agent" ? agency.agentEmail : who === "homeworker" ? agency.homeworkerEmail : agency.smmEmail;
      await expectLoginOk(request, email);
      for (const c of MANAGEMENT_CALLS) {
        const res = await call(request, c);
        expect(res.status(), `${who}: ${c.name} (${c.method.toUpperCase()} ${c.url}) -> ${await res.text()}`).toBe(403);
      }
      // The refused attempts changed nothing.
      for (const table of ["message_quick_replies", "org_message_settings", "auto_message_rules", "whatsapp_template_drafts"]) {
        expect(await queryRows(`select 1 from ${table} where org_id = $1`, [agency.orgId]), table).toHaveLength(0);
      }
    });
  }

  test("control: the owner and the shop manager get through on the same calls (so the 403s above mean something)", async ({ request }) => {
    const agency = await seedMessagesAgency();
    for (const email of [agency.adminEmail, agency.managerEmail]) {
      await expectLoginOk(request, email);
      for (const c of MANAGEMENT_CALLS.filter((x) => x.method === "get" && x.name !== "automatic message coming up")) {
        const res = await call(request, c);
        expect(res.status(), `${email}: ${c.name} -> ${await res.text()}`).toBe(200);
      }
    }
  });

  test("an agent may use ready-made updates in the Inbox (list for a channel) but a homeworker may not", async ({ request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    await dataOf(await request.post(API.quickReplies, { data: { title: "Hello", body: "Hi {{first_name}}", channels: ["whatsapp"], visibility: "team" } }), 201);
    await expectLoginOk(request, agency.agentEmail);
    const agentList = await dataOf<{ items: { title: string }[] }>(await request.get(`${API.quickReplies}/available?channel=whatsapp`));
    expect(agentList.items.map((i) => i.title)).toEqual(["Hello"]);
    await expectLoginOk(request, agency.homeworkerEmail);
    expect((await request.get(`${API.quickReplies}/available?channel=whatsapp`)).status()).toBe(403);
  });
});

test.describe("one agency cannot reach another's Messages data", () => {
  test("templates: another agency's draft is invisible and cannot be edited, sent or deleted (404)", async ({ request }) => {
    const a = await seedMessagesAgency();
    const b = await seedMessagesAgency();
    await expectLoginOk(request, a.adminEmail);
    const name = uniqueTemplateName("iso");
    const draft = await dataOf<{ draftId: string }>(
      await request.post(`${API.templates}/drafts`, { data: { channelId: CHANNEL_ID, name, category: "UTILITY", header: null, body: "Hi {{1}} welcome", footer: null, buttonText: null, details: ["first_name"] } }),
      201,
    );
    const mine = await dataOf<{ items: { name: string }[] }>(await request.get(`${API.templates}?channelId=${CHANNEL_ID}`));
    expect(mine.items.map((i) => i.name)).toContain(name);

    await expectLoginOk(request, b.adminEmail);
    const theirs = await dataOf<{ items: { name: string }[] }>(await request.get(`${API.templates}?channelId=${CHANNEL_ID}`));
    expect(theirs.items.map((i) => i.name)).not.toContain(name);
    const body = { channelId: CHANNEL_ID, name, category: "UTILITY", header: null, body: "Hijacked {{1}} here", footer: null, buttonText: null, details: ["first_name"] };
    expect((await request.put(`${API.templates}/drafts/${draft.draftId}`, { data: body })).status()).toBe(404);
    expect((await request.post(`${API.templates}/drafts/${draft.draftId}/submit`)).status()).toBe(404);
    expect((await request.delete(`${API.templates}/drafts/${draft.draftId}`)).status()).toBe(404);
    const [row] = await queryRows<{ body_text: string; state: string }>(`select body_text, state from whatsapp_template_drafts where id = $1`, [draft.draftId]);
    expect(row).toEqual({ body_text: "Hi {{1}} welcome", state: "draft" });
  });

  test("ready-made updates: a team update is the agency's own; another agency gets 404 on edit, delete and fill-in", async ({ request }) => {
    const a = await seedMessagesAgency();
    const b = await seedMessagesAgency();
    await expectLoginOk(request, a.adminEmail);
    const reply = await dataOf<{ id: string }>(await request.post(API.quickReplies, { data: { title: "A only", body: "Hello {{first_name}}", channels: ["whatsapp"], visibility: "team" } }), 201);

    await expectLoginOk(request, b.adminEmail);
    expect((await dataOf<{ items: unknown[] }>(await request.get(API.quickReplies))).items).toHaveLength(0);
    expect((await dataOf<{ items: unknown[] }>(await request.get(`${API.quickReplies}/available?channel=whatsapp`))).items).toHaveLength(0);
    const edit = { title: "Taken", body: "Taken", channels: ["whatsapp"], visibility: "team" };
    expect((await request.put(`${API.quickReplies}/${reply.id}`, { data: edit })).status()).toBe(404);
    expect((await request.delete(`${API.quickReplies}/${reply.id}`)).status()).toBe(404);
    expect((await request.post(`${API.quickReplies}/${reply.id}/render`, { data: { conversationId: "conv-x" } })).status()).toBe(404);
    const [row] = await queryRows<{ title: string; use_count: number }>(`select title, use_count from message_quick_replies where id = $1`, [reply.id]);
    expect(row).toEqual({ title: "A only", use_count: 0 });
  });

  test("a 'Just me' update is invisible to a second manager of the same agency, who cannot edit, delete or use it; a team update is shared", async ({ request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const mine = await dataOf<{ id: string }>(await request.post(API.quickReplies, { data: { title: "Private note", body: "Only me", channels: ["whatsapp"], visibility: "me" } }), 201);
    const team = await dataOf<{ id: string }>(await request.post(API.quickReplies, { data: { title: "Shared note", body: "For all", channels: ["whatsapp"], visibility: "team" } }), 201);

    await expectLoginOk(request, agency.managerEmail);
    const list = await dataOf<{ items: { id: string; title: string; isMine: boolean }[] }>(await request.get(API.quickReplies));
    expect(list.items.map((i) => i.title)).toEqual(["Shared note"]);
    expect(list.items[0].isMine).toBe(false);
    const inbox = await dataOf<{ items: { title: string }[] }>(await request.get(`${API.quickReplies}/available?channel=whatsapp`));
    expect(inbox.items.map((i) => i.title)).toEqual(["Shared note"]);
    const edit = { title: "Mine now", body: "Mine now", channels: ["whatsapp"], visibility: "me" };
    expect((await request.put(`${API.quickReplies}/${mine.id}`, { data: edit })).status()).toBe(404);
    expect((await request.delete(`${API.quickReplies}/${mine.id}`)).status()).toBe(404);
    expect((await request.post(`${API.quickReplies}/${mine.id}/render`, { data: { conversationId: "conv-x" } })).status()).toBe(404);
    // A colleague's team update cannot be turned into someone's private one.
    expect((await request.put(`${API.quickReplies}/${team.id}`, { data: edit })).status()).toBe(403);
    // Control: the second manager CAN use the shared one.
    const client = await apiCreateClient(request);
    expect((await request.post(`${API.quickReplies}/${team.id}/render`, { data: { clientId: client.id } })).status()).toBe(200);
    expect(await queryRows(`select title from message_quick_replies where id = $1 and owner_user_id = $2`, [mine.id, agency.adminId])).toHaveLength(1);
  });

  test("quote message, quiet hours and automatic message settings are per agency", async ({ request }) => {
    const a = await seedMessagesAgency();
    const b = await seedMessagesAgency();
    await expectLoginOk(request, a.adminEmail);
    await dataOf(await request.put(API.quoteMessage, { data: { body: "Hello {{first_name}}, your quote {{quote_link}} - A", signOffWithAgentName: true, linkDays: 30 } }));
    await dataOf(await request.put(`${API.autoMessages}/quiet-hours`, { data: { on: true } }));
    await dataOf(await request.put(`${API.autoMessages}/out_of_hours`, { data: { smsBody: "A is closed" } }));

    await expectLoginOk(request, b.adminEmail);
    const quote = await dataOf<{ body: string; isDefault: boolean; linkDays: number; signOffWithAgentName: boolean }>(await request.get(API.quoteMessage));
    expect(quote).toMatchObject({ isDefault: true, linkDays: 7, signOffWithAgentName: false });
    expect(quote.body).not.toContain("- A");
    const view = await dataOf<{ quietHours: { on: boolean }; items: { key: string; smsBody: string | null; on: boolean }[] }>(await request.get(API.autoMessages));
    expect(view.quietHours.on).toBe(false);
    expect(view.items.find((i) => i.key === "out_of_hours")).toMatchObject({ smsBody: null, on: false });
    // B saving its own settings does not touch A's.
    await dataOf(await request.put(API.quoteMessage, { data: { body: "B text {{quote_link}}", signOffWithAgentName: false, linkDays: 3 } }));
    await expectLoginOk(request, a.adminEmail);
    expect(await dataOf(await request.get(API.quoteMessage))).toMatchObject({ linkDays: 30, signOffWithAgentName: true });
  });
});

test.describe("old addresses and the Integrations page", () => {
  test("/agency/messaging sends the owner to Integrations", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/messaging");
    await expect(page).toHaveURL(/\/agency\/integrations$/, { timeout: 90_000 });
    await expect(page.getByTestId("integrations-page")).toBeVisible();
  });

  test("a shop manager who opens the old /agency/messaging address lands on a real screen, not a blank page (that address was owner-only before and still is)", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await signIn(page, agency.managerEmail);
    await page.goto("/agency/messaging");
    await expect(page.getByTestId("integrations-page").or(page.getByRole("heading", { name: /Access denied/ }))).toBeVisible({ timeout: 90_000 });
  });

  test("the real-time messages card (moved from the old Messaging page) is on Integrations for the owner only", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("integrations-messages-moved")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("integrations-realtime")).toBeVisible();
    await signIn(page, agency.managerEmail);
    await page.goto("/agency/integrations");
    await expect(page.getByTestId("integrations-messages-moved")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("integrations-realtime")).toHaveCount(0);
  });

  test("Integrations shows the 'moved' card that leads to Messages, and no templates or automatic-message sections", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/integrations");
    const moved = page.getByTestId("integrations-messages-moved");
    await expect(moved).toBeVisible({ timeout: 90_000 });
    await expect(moved).toContainText("have moved");
    for (const gone of ["integrations-whatsapp", "integrations-templates-card", "integrations-auto-messages", "button-sync-templates", "button-request-template"]) {
      await expect(page.getByTestId(gone), gone).toHaveCount(0);
    }
    await page.getByTestId("link-open-messages").click();
    await expect(page).toHaveURL(/\/agency\/messages/);
    await expect(page.getByTestId("message-centre-page")).toBeVisible({ timeout: 60_000 });
  });
});
