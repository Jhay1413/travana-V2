import type { Locator, Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { FAKE_RECONNECT_TOKEN, fakeProviders } from "../helpers/fake-providers";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { disconnectAll, saveQuoteTemplate } from "../helpers/messaging";
import { API, CHANNEL_ID, apiApprovedTemplate, apiListTemplates, apiTemplate, openMessages, seedMessagesAgency, uniqueTemplateName } from "../helpers/messages";
import { queryRows } from "../helpers/seed";

/**
 * The WhatsApp templates tab, driven like a person would: write a template, fix what the checklist complains about, send it to
 * Meta, wait, see it approved. "Meta" is the loopback fake (helpers/fake-providers.ts): a template it takes starts as
 * waiting, and the spec flips it to approved / rejected exactly as Meta would. Every template name is unique because the
 * fake's list is shared by every agency of a run.
 */

test.beforeEach(async () => {
  test.setTimeout(180_000);
});
test.afterAll(async () => {
  await disconnectAll();
});

const body = (page: Page): Locator => page.getByTestId("template-body").locator("textarea");
const field = (page: Page, id: string): Locator => page.getByTestId(id).locator("input");
const chip = (page: Page, name: string): Locator => page.getByTestId("template-detail-chips").getByRole("button", { name: `+ ${name}` });
const row = (page: Page, key: string): Locator => page.getByTestId(`template-row-${key}`);

/** Puts the caret at a place in the message, then presses a detail chip, as a person would. */
async function insertAt(page: Page, at: number | "end", detail: string): Promise<void> {
  const box = body(page);
  await box.evaluate((el: HTMLTextAreaElement, position) => {
    el.focus();
    const to = position === "end" ? el.value.length : position;
    el.setSelectionRange(to, to);
  }, at);
  await chip(page, detail).click();
}

async function startNew(page: Page): Promise<void> {
  await page.getByTestId("templates-new").click();
  await expect(page.getByTestId("template-editor-heading")).toHaveText("New template");
}

/** A valid two-detail message written through the screen, ready to send. */
async function writeValidTemplate(page: Page, name: string): Promise<void> {
  await field(page, "template-name").fill(name);
  await body(page).fill("Hi , your holiday to  is confirmed. Thank you");
  await insertAt(page, 3, "First name");
  const text = await body(page).inputValue();
  await insertAt(page, text.indexOf("to ") + 3, "Destination");
  await expect(body(page)).toHaveValue("Hi {{1}}, your holiday to {{2}} is confirmed. Thank you");
}

test.describe("writing a template", () => {
  test("the checklist blocks Send until everything is fixed, and says what to fix", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail);
    await startNew(page);

    const send = page.getByTestId("template-send");
    await expect(send).toBeDisabled();
    await expect(page.getByTestId("template-send-reason")).toContainText("Fix the points marked !");

    // A bad name and a message that ends with a detail: both rows turn red with their reason.
    await field(page, "template-name").fill("Bad Name!");
    await body(page).fill("Hello and welcome");
    await insertAt(page, "end", "First name");
    await expect(page.getByTestId("template-check-name")).toHaveAttribute("data-ok", "false");
    await expect(page.getByTestId("template-check-edges")).toHaveAttribute("data-ok", "false");
    await expect(send).toBeDisabled();

    // Fix them one at a time: Send stays off until the last one is fixed.
    await field(page, "template-name").fill(uniqueTemplateName("check"));
    await expect(page.getByTestId("template-check-name")).toHaveAttribute("data-ok", "true");
    await expect(send).toBeDisabled();
    await body(page).fill("Hello {{1}} and welcome");
    await expect(page.getByTestId("template-check-edges")).toHaveAttribute("data-ok", "true");
    await expect(page.getByTestId("template-check-order")).toHaveAttribute("data-ok", "true");
    await expect(send).toBeEnabled();
    await expect(page.getByTestId("template-send-reason")).toHaveCount(0);
  });

  test("a detail chip inserts at the cursor, numbers follow the order of appearance, and removing a middle detail renumbers", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail);
    await startNew(page);
    await body(page).fill("Hi there, your trip is on time");

    // 1. At the cursor, not at the end.
    await insertAt(page, 3, "First name");
    await expect(body(page)).toHaveValue("Hi {{1}}there, your trip is on time");
    // 2. A later detail is {{2}}.
    const afterFirst = await body(page).inputValue();
    await insertAt(page, afterFirst.indexOf("trip"), "Destination");
    await expect(body(page)).toHaveValue("Hi {{1}}there, your {{2}}trip is on time");
    // 3. A detail added BEFORE the others takes {{1}} and pushes the rest along.
    await insertAt(page, 0, "Agent name");
    await expect(body(page)).toHaveValue("{{1}}Hi {{2}}there, your {{3}}trip is on time");
    await expect(page.getByTestId("template-mapping-1")).toContainText("Agent name");
    await expect(page.getByTestId("template-mapping-2")).toContainText("First name");
    await expect(page.getByTestId("template-mapping-3")).toContainText("Destination");
    await expect(page.getByTestId("template-check-edges")).toHaveAttribute("data-ok", "false");

    // 4. Delete the MIDDLE one by hand: the last becomes {{2}} and keeps its meaning (Destination).
    await body(page).fill("{{1}}Hi there, your {{3}}trip is on time");
    await expect(body(page)).toHaveValue("{{1}}Hi there, your {{2}}trip is on time");
    await expect(page.getByTestId("template-mapping-1")).toContainText("Agent name");
    await expect(page.getByTestId("template-mapping-2")).toContainText("Destination");
    await expect(page.getByTestId("template-mapping-3")).toHaveCount(0);
    // The preview shows sample values, not {{n}}.
    await expect(page.getByTestId("phone-preview")).not.toContainText("{{");
  });

  test("counters stop typing at the limit (header 60, button 25, message 1,024)", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail);
    await startNew(page);

    await field(page, "template-header").pressSequentially("h".repeat(70));
    await expect(field(page, "template-header")).toHaveValue("h".repeat(60));
    await expect(page.getByTestId("template-header")).toContainText("60 of 60");

    await field(page, "template-button").pressSequentially("b".repeat(40));
    await expect(field(page, "template-button")).toHaveValue("b".repeat(25));
    await expect(page.getByTestId("template-button")).toContainText("25 of 25");

    // Pasting past the limit is cut at the limit too.
    await body(page).fill("m".repeat(1100));
    await expect((await body(page).inputValue()).length).toBe(1024);
    await expect(page.getByTestId("template-body")).toContainText(/1,?024 of 1,?024/);
  });

  test("a name another template already uses is refused on screen and by the server (409)", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const taken = uniqueTemplateName("taken");
    await apiApprovedTemplate(request, taken, "Hi {{1}}, thanks for booking with us. Bye", ["first_name"]);

    await openMessages(page, agency.adminEmail);
    await startNew(page);
    await field(page, "template-name").fill(taken);
    await body(page).fill("Hello {{1}} again");
    await expect(page.getByTestId("template-check-name-free")).toHaveAttribute("data-ok", "false");
    await expect(page.getByTestId("template-check-name-free")).toContainText(`A template called ${taken} already exists`);
    await expect(page.getByTestId("template-send")).toBeDisabled();

    const res = await request.post(`${API.templates}/drafts`, {
      data: { channelId: CHANNEL_ID, name: taken.toUpperCase().toLowerCase(), category: "UTILITY", header: null, body: "Hello again", footer: null, buttonText: null, details: [] },
    });
    expect(res.status()).toBe(409);
    expect(await res.text()).toContain("already exists");
    // Nothing was created by the refused attempt.
    expect(await queryRows(`select 1 from whatsapp_template_drafts where org_id = $1 and state = 'draft'`, [agency.orgId])).toHaveLength(0);
  });

  test("Send is off when WhatsApp needs reconnecting, with the reason shown, and the banner offers Reconnect", async ({ page }) => {
    const agency = await seedMessagesAgency({ token: FAKE_RECONNECT_TOKEN });
    await openMessages(page, agency.adminEmail);
    await expect(page.getByTestId("connection-banner-needs_reconnect")).toBeVisible();
    await expect(page.getByTestId("connection-banner-needs_reconnect").getByRole("link")).toBeVisible();
    await startNew(page);
    await writeValidTemplate(page, uniqueTemplateName("recon"));
    await expect(page.getByTestId("template-check-edges")).toHaveAttribute("data-ok", "true");
    await expect(page.getByTestId("template-send")).toBeDisabled();
    await expect(page.getByTestId("template-send-reason")).toContainText("Reconnect WhatsApp first");
    // The server agrees if the screen is bypassed.
    await expectLoginOk(page.request, agency.adminEmail);
    await page.request.post(`${API.templates}/drafts`, {
      data: { channelId: CHANNEL_ID, name: uniqueTemplateName("recon_api"), category: "UTILITY", header: null, body: "Hello {{1}} again", footer: null, buttonText: null, details: ["first_name"] },
    });
    const drafts = await apiListTemplates(page.request);
    const draft = drafts.find((t) => t.draftId);
    expect(draft).toBeTruthy();
    const res = await page.request.post(`${API.templates}/drafts/${draft?.draftId}/submit`);
    expect(res.status(), await res.text()).toBe(409);
    expect(await res.text()).toContain("needs reconnecting");
    // And nothing reached "Meta".
    expect((await fakeProviders.calls()).filter((c) => c.method === "POST" && c.path === "/whatsapp-templates" && JSON.stringify(c.body).includes("recon"))).toHaveLength(0);
  });

  test("switching to another template with unsaved edits asks first: Keep editing stays, Discard moves on", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const existing = uniqueTemplateName("disc");
    await apiApprovedTemplate(request, existing, "Hi {{1}}, thanks for booking with us. Bye", ["first_name"]);

    await openMessages(page, agency.adminEmail);
    await startNew(page);
    await field(page, "template-name").fill("half_written");
    await row(page, `live:tpl-${existing}`).click();
    await expect(page.getByTestId("discard-dialog")).toBeVisible();
    await expect(page.getByTestId("discard-dialog")).toContainText("Discard your changes?");
    // Keep editing is the focused default: Enter keeps the edits.
    await expect(page.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("discard-dialog")).toHaveCount(0);
    await expect(field(page, "template-name")).toHaveValue("half_written");
    await expect(page.getByTestId("template-editor-heading")).toHaveText("New template");

    // Discard: the other template opens and the edits are gone.
    await row(page, `live:tpl-${existing}`).click();
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(page.getByTestId("template-editor-heading")).toHaveText(existing);
    // With nothing unsaved no dialog appears.
    await page.getByTestId("templates-new").click();
    await expect(page.getByTestId("discard-dialog")).toHaveCount(0);
    await expect(page.getByTestId("template-editor-heading")).toHaveText("New template");
  });
});

test.describe("sending to Meta and the answer", () => {
  test("draft, send to Meta, waiting, the fake approves, Approved after a refresh", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail);
    await startNew(page);
    const name = uniqueTemplateName("life");
    await writeValidTemplate(page, name);

    // Save as a draft first: it is listed with a Draft pill and nothing went to Meta.
    await page.getByTestId("template-save-draft").click();
    const draftRow = page.getByTestId(/^template-row-draft:/).filter({ hasText: name });
    await expect(draftRow).toBeVisible();
    await expect(draftRow.getByTestId("status-pill-draft")).toBeVisible();
    expect((await fakeProviders.templates()).some((t) => t.name === name)).toBe(false);

    // Send it: Waiting for Meta, locked for editing.
    await expect(page.getByTestId("template-send")).toBeEnabled();
    await page.getByTestId("template-send").click();
    await expect(page.getByTestId("templates-notice")).toContainText(`${name} sent to Meta`);
    const sentRow = page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name });
    await expect(sentRow.getByTestId("status-pill-pending")).toHaveText("Waiting for Meta");
    await sentRow.click();
    await expect(page.getByTestId("template-readonly-note")).toBeVisible();
    const sent = (await fakeProviders.templates()).find((t) => t.name === name);
    expect(sent?.status).toBe("PENDING");
    expect(sent?.body_text).toBe("Hi {{1}}, your holiday to {{2}} is confirmed. Thank you");

    // Meta approves; nothing changes on screen until the list is read again.
    await fakeProviders.setTemplateStatus(name, "APPROVED");
    await page.getByTestId("templates-sync").click();
    await expect(page.getByTestId("templates-notice")).toContainText("Checked with Meta");
    const approved = page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name });
    await expect(approved.getByTestId("status-pill-approved")).toHaveText("Approved");
    await expect(approved.getByTestId("status-pill-pending")).toHaveCount(0);
    // It survives a reload, and it knows what each number stands for (it was written here).
    await page.reload();
    await expect(page.getByTestId("templates-tab")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name }).getByTestId("status-pill-approved")).toBeVisible();
    await page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name }).click();
    await expect(page.getByTestId("template-mapping-1")).toContainText("First name");
    await expect(page.getByTestId("template-mapping-2")).toContainText("Destination");
    // The hero tile counts it.
    await expect(page.getByText("WhatsApp templates approved", { exact: true })).toBeVisible();
  });

  test("after Send to Meta the editor stays on the template that was just sent (locked, waiting) and does not jump to another one", async ({ page }) => {
    const agency = await seedMessagesAgency();
    await openMessages(page, agency.adminEmail);
    await startNew(page);
    const name = uniqueTemplateName("stay");
    await writeValidTemplate(page, name);
    await page.getByTestId("template-send").click();
    await expect(page.getByTestId("templates-notice")).toContainText(`${name} sent to Meta`);
    await expect(page.getByTestId("template-editor-heading"), "the editor must stay on the template that was just sent").toHaveText(name);
    await expect(page.getByTestId("template-readonly-note")).toBeVisible();
  });

  test("a rejected template shows the red box with Meta's reason", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const name = uniqueTemplateName("rej");
    const draft = await dataOf<{ draftId: string }>(
      await request.post(`${API.templates}/drafts`, { data: { channelId: CHANNEL_ID, name, category: "UTILITY", header: null, body: "Hi {{1}}, your trip is booked. Bye", footer: null, buttonText: null, details: ["first_name"] } }),
      201,
    );
    await dataOf(await request.post(`${API.templates}/drafts/${draft.draftId}/submit`));
    await fakeProviders.setTemplateStatus(name, "REJECTED", "The example does not match the message");

    await openMessages(page, agency.adminEmail);
    const listed = page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name });
    await expect(listed.getByTestId("status-pill-rejected")).toBeVisible();
    await listed.click();
    await expect(page.getByTestId("template-rejected-box")).toContainText("Meta rejected this template.");
    await expect(page.getByTestId("template-rejected-reason")).toContainText("The example does not match the message");
  });

  test("a rejected template written here can be corrected and sent again ('Send to Meta again')", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const name = uniqueTemplateName("resend");
    const draft = await dataOf<{ draftId: string }>(
      await request.post(`${API.templates}/drafts`, { data: { channelId: CHANNEL_ID, name, category: "UTILITY", header: null, body: "Hi {{1}}, your trip is booked. Bye", footer: null, buttonText: null, details: ["first_name"] } }),
      201,
    );
    await dataOf(await request.post(`${API.templates}/drafts/${draft.draftId}/submit`));
    await fakeProviders.setTemplateStatus(name, "REJECTED", "Please remove the word Bye");
    await openMessages(page, agency.adminEmail);
    await page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name }).click();
    await expect(page.getByTestId("template-rejected-box")).toBeVisible();
    // The message and its details are the ones it was written with, and it can be sent again.
    await expect(body(page)).toHaveValue("Hi {{1}}, your trip is booked. Bye");
    await expect(page.getByTestId("template-mapping-1")).toContainText("First name");
    await expect(page.getByTestId("template-details-only-note")).toHaveCount(0);
    await expect(page.getByTestId("template-send")).toHaveText("Send to Meta again");
    await expect(page.getByTestId("template-send")).toBeEnabled();
  });

  test("a rejection with no reason from Meta still reads 'Meta rejected this template.'", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const name = uniqueTemplateName("rej0");
    const draft = await dataOf<{ draftId: string }>(
      await request.post(`${API.templates}/drafts`, { data: { channelId: CHANNEL_ID, name, category: "UTILITY", header: null, body: "Hi {{1}}, your trip is booked. Bye", footer: null, buttonText: null, details: ["first_name"] } }),
      201,
    );
    await dataOf(await request.post(`${API.templates}/drafts/${draft.draftId}/submit`));
    await fakeProviders.setTemplateStatus(name, "REJECTED");
    await openMessages(page, agency.adminEmail);
    await page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: name }).click();
    await expect(page.getByTestId("template-rejected-box")).toBeVisible();
    await expect(page.getByTestId("template-rejected-box")).toContainText("Meta rejected this template.");
  });

  test("paused and disabled templates show their own pills", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const paused = uniqueTemplateName("paus");
    const disabled = uniqueTemplateName("disa");
    await apiApprovedTemplate(request, paused, "Hi {{1}}, thanks for your trip. Bye", ["first_name"]);
    await apiApprovedTemplate(request, disabled, "Hi {{1}}, thanks for your trip. Bye", ["first_name"]);
    await fakeProviders.setTemplateStatus(paused, "PAUSED");
    await fakeProviders.setTemplateStatus(disabled, "DISABLED");
    await openMessages(page, agency.adminEmail);
    await expect(page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: paused }).getByTestId("status-pill-paused")).toHaveText("Paused");
    await expect(page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: disabled }).getByTestId("status-pill-disabled")).toHaveText("Disabled");
  });
});

test.describe("editing an approved template", () => {
  test("the old version keeps being the quote template until Meta approves the new one, then the setting follows", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const name = uniqueTemplateName("qedit");
    const original = await apiApprovedTemplate(request, name, "Hi {{1}}, your quote is ready: {{2}} See you soon", ["first_name", "quote_link"]);
    await saveQuoteTemplate(agency.orgId, name);
    const quoteTemplate = async () => (await dataOf<{ whatsappTemplate: { name: string; status: string } | null }>(await request.get(API.quoteMessage))).whatsappTemplate;
    expect(await quoteTemplate()).toMatchObject({ name, status: "approved" });
    expect((await apiTemplate(request, name))?.usedBy).toContain("quote_link");

    await openMessages(page, agency.adminEmail);
    await page.getByTestId(`template-row-${original.key}`).click();
    await expect(page.getByTestId("template-approved-note")).toContainText("The approved version keeps working");
    // The name cannot be changed: Meta gets the new version under a numbered name.
    await expect(field(page, "template-name")).toBeDisabled();

    // Edit, save as a draft: "Changes not sent" beside Approved, and the setting still names the old template.
    await body(page).fill("Hi {{1}}, your quote is ready: {{2}} See you very soon");
    await page.getByTestId("template-save-draft").click();
    const listed = page.getByTestId(`template-row-${original.key}`);
    await expect(listed.getByTestId("status-pill-approved")).toBeVisible();
    await expect(listed.getByTestId("status-pill-changes_not_sent")).toHaveText("Changes not sent");
    expect(await quoteTemplate()).toMatchObject({ name, status: "approved" });
    expect((await fakeProviders.templates()).filter((t) => t.name.startsWith(name))).toHaveLength(1);

    // Send the change: a NEW template (numbered name) is waiting at Meta, the old one is untouched and still in use.
    await expect(page.getByTestId("template-send")).toHaveText("Send changes to Meta");
    await page.getByTestId("template-send").click();
    await expect(listed.getByTestId("status-pill-pending")).toBeVisible();
    const waiting = await apiTemplate(request, name);
    const newName = waiting?.pendingChange?.name ?? "";
    expect(newName).toMatch(new RegExp(`^${name}_v\\d+$`));
    expect(waiting?.pendingChange?.state).toBe("waiting");
    expect((await fakeProviders.templates()).find((t) => t.name === newName)?.status).toBe("PENDING");
    expect((await fakeProviders.templates()).find((t) => t.name === name)?.status).toBe("APPROVED");
    expect(await quoteTemplate()).toMatchObject({ name, status: "approved" });
    // A real quote template send would still use the old one: the saved setting row names it.
    expect((await queryRows<{ quote_template_name: string }>(`select quote_template_name from org_whatsapp_settings where org_id = $1`, [agency.orgId]))[0].quote_template_name).toBe(name);

    // Meta approves the new version; after a refresh the setting names the new version and the old one leaves the list.
    await fakeProviders.setTemplateStatus(newName, "APPROVED");
    await page.getByTestId("templates-sync").click();
    await expect(page.getByTestId("templates-notice")).toContainText("Checked with Meta");
    await expect(page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: newName })).toBeVisible();
    await expect(page.getByTestId(/^template-row-(live|draft):/).filter({ hasText: new RegExp(`^${name}(?!_v)`) })).toHaveCount(0);
    expect(await quoteTemplate()).toMatchObject({ name: newName, status: "approved" });
    expect((await queryRows<{ quote_template_name: string }>(`select quote_template_name from org_whatsapp_settings where org_id = $1`, [agency.orgId]))[0].quote_template_name).toBe(newName);
  });

  test("a template in use cannot be deleted (screen and server say where), an unused one can", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    await expectLoginOk(request, agency.adminEmail);
    const used = uniqueTemplateName("inuse");
    const spare = uniqueTemplateName("spare");
    const usedItem = await apiApprovedTemplate(request, used, "Hi {{1}}, your quote is ready: {{2}} See you soon", ["first_name", "quote_link"]);
    const spareItem = await apiApprovedTemplate(request, spare, "Hi {{1}}, thanks for your trip. Bye", ["first_name"]);
    await saveQuoteTemplate(agency.orgId, used);

    await openMessages(page, agency.adminEmail);
    await page.getByTestId(`template-row-${usedItem.key}`).click();
    await page.getByTestId("template-delete").click();
    await expect(page.getByTestId("template-delete-dialog")).toBeVisible();
    await page.getByTestId("template-delete-confirm").click();
    await expect(page.getByTestId("template-delete-error")).toContainText("is in use by the quote link message");
    expect((await fakeProviders.templates()).some((t) => t.name === used)).toBe(true);
    await page.getByTestId("template-delete-cancel").click();

    const api = await request.delete(`${API.templates}/live/${usedItem.liveTemplateId}?channelId=${CHANNEL_ID}`);
    expect(api.status()).toBe(409);
    expect(await api.text()).toContain("TEMPLATE_IN_USE");

    // Control: the one nothing uses is deleted at "Meta" too.
    await page.getByTestId(`template-row-${spareItem.key}`).click();
    await page.getByTestId("template-delete").click();
    await page.getByTestId("template-delete-confirm").click();
    await expect(page.getByTestId("templates-notice")).toContainText(`${spare} deleted`);
    await expect(page.getByTestId(`template-row-${spareItem.key}`)).toHaveCount(0);
    expect((await fakeProviders.templates()).some((t) => t.name === spare)).toBe(false);
  });
});

test.describe("a template that was not written in Travana", () => {
  test("its numbers show 'Not set' until each is given a detail, which saves without sending anything to Meta", async ({ page, request }) => {
    const agency = await seedMessagesAgency();
    const legacy = uniqueTemplateName("legacy");
    await fakeProviders.addTemplate(legacy, "Hello {{1}}, your trip to {{2}} is soon. Bye");
    await expectLoginOk(request, agency.adminEmail);
    expect((await apiTemplate(request, legacy))?.details).toBeNull();

    await openMessages(page, agency.adminEmail);
    await page.getByTestId(`template-row-live:tpl-${legacy}`).click();
    await expect(page.getByTestId("template-details-only-note")).toBeVisible();
    await expect(page.getByTestId("template-mapping-1")).toContainText("Not set");
    await expect(page.getByTestId("template-save-details")).toBeDisabled();
    const before = (await fakeProviders.calls()).filter((c) => c.method === "POST" && c.path === "/whatsapp-templates").length;
    await chip(page, "First name").click();
    await chip(page, "Destination").click();
    await expect(page.getByTestId("template-mapping-1")).toContainText("First name");
    await expect(page.getByTestId("template-mapping-2")).toContainText("Destination");
    await page.getByTestId("template-save-details").click();
    await expect(page.getByTestId("templates-notice")).toContainText("Nothing was sent to Meta");
    expect((await apiTemplate(request, legacy))?.details).toEqual(["first_name", "destination"]);
    expect((await fakeProviders.calls()).filter((c) => c.method === "POST" && c.path === "/whatsapp-templates").length).toBe(before);
  });
});

// Keeps the helper imports used in every branch of the file.
void signIn;
