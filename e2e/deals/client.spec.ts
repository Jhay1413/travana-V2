import { chooseOption } from "../helpers/ui";
import { PHONE_ERROR_MESSAGE } from "../../shared/phone";
import type { Page } from "@playwright/test";
import { FAKE_POSTCODE } from "../helpers/browser-guard";
import { apiCreateClient, apiCreateEnquiry, dataOf, dbClient, signIn, uniqueSurname } from "../helpers/deals";
import { expect, expectLoginOk, expectToast, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedDealsAgency, seedMember, unique } from "../helpers/seed";

/** Opens the New Client dialog from the header + menu, on the /clients page. */
async function openNewClientDialog(page: Page) {
  await page.goto("/clients");
  await page.getByTestId("button-primary-action").click();
  await page.getByTestId("button-primary-action-client").click();
  const dialog = page.getByTestId("dialog-new-client");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function fillRequired(page: Page, last: string, phone = "07700900222") {
  await page.getByTestId("input-first-name").fill("Nina");
  await page.getByTestId("input-last-name").fill(last);
  await page.getByTestId("input-phone").fill(phone);
}

test.describe("clients", () => {
  test("the client header has no Pin or Share button, and shows Referred by on the name row with the address under it", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const referrer = await apiCreateClient(page.request);
    const client = await apiCreateClient(page.request, { city: "Leeds" });

    await page.goto(`/clients/${client.id}`);
    await expect(page.getByTestId("client-center-header")).toContainText(client.surename);
    await expect(page.getByTestId("client-index-pin")).toHaveCount(0);
    await expect(page.getByTestId("client-index-share")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /pin client|share client/i })).toHaveCount(0);

    await page.getByTestId("button-set-referrer").click();
    await page.getByTestId("input-referrer-search").fill(referrer.surename);
    await page.getByTestId(`referrer-option-${referrer.id}`).click();
    const pill = page.getByTestId("client-index-referrer");
    await expect(pill).toContainText(referrer.surename);

    const name = (await page.getByTestId("client-center-header").boundingBox())!;
    const phone = (await page.getByTestId("client-index-phone").boundingBox())!;
    const badge = (await page.getByTestId("client-index-badge").boundingBox())!;
    const ref = (await pill.boundingBox())!;
    const address = (await page.getByTestId("client-center-header-contact").boundingBox())!;
    const centre = (b: { y: number; height: number }) => b.y + b.height / 2;
    for (const other of [phone, badge, ref]) expect(Math.abs(centre(other) - centre(name))).toBeLessThan(name.height);
    expect(address.y).toBeGreaterThan(ref.y + ref.height - 2);
  });

  test("creates a client through the New Client dialog and lands on their page with the saved details", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedDealsAgency();
    const agentId = await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    const email = `${unique("n")}@e2e.test`;

    await openNewClientDialog(page);
    await expect(page.getByTestId("button-save-client")).toBeDisabled();
    await chooseOption(page, page.getByTestId("select-title"), "Ms");
    await fillRequired(page, last);
    await page.getByTestId("input-email").fill(email);
    await chooseOption(page, page.getByTestId("select-client-type"), "Repeat Client");
    await expect(page.getByTestId("button-save-client")).toBeEnabled();
    await page.getByTestId("button-save-client").click();

    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("client-center-header")).toContainText(`Nina ${last}`);

    const id = page.url().split("/").pop()!;
    const row = await dbClient(id);
    expect(row).toMatchObject({
      firstName: "Nina",
      surename: last,
      phoneNumber: "07700900222",
      email,
      title: "Ms",
      badge: "Repeat Client",
      orgId: agency.orgId,
      branchId: agency.branchId,
      createdBy: agentId,
      status: "active",
    });
  });

  test("the New Client dialog has the same Date of birth field as Edit; a client created with one shows it in the Edit dialog and is stored", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();

    const dialog = await openNewClientDialog(page);
    await expect(dialog.getByLabel("Date of birth")).toBeVisible();
    await expect(dialog.getByTestId("input-dob")).toHaveAttribute("type", "date");
    await fillRequired(page, last);
    await dialog.getByTestId("input-dob").fill("1985-03-09");
    await page.getByTestId("button-save-client").click();

    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("client-center-header")).toContainText(`Nina ${last}`);
    const id = page.url().split("/").pop()!;
    expect((await dbClient(id)).DOB).toBe("1985-03-09");

    await page.getByTestId("client-index-more").click();
    await page.getByTestId("client-index-menu-edit").click();
    const edit = page.getByTestId("dialog-edit-client");
    await expect(edit.getByLabel("Date of birth")).toHaveValue("1985-03-09");
  });

  test("a client created without a date of birth saves fine and has no date of birth", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();

    await openNewClientDialog(page);
    await fillRequired(page, last);
    await expect(page.getByTestId("input-dob")).toHaveValue("");
    await expect(page.getByTestId("button-save-client")).toBeEnabled();
    await page.getByTestId("button-save-client").click();

    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    const id = page.url().split("/").pop()!;
    expect((await dbClient(id)).DOB).toBeNull();

    await page.getByTestId("client-index-more").click();
    await page.getByTestId("client-index-menu-edit").click();
    await expect(page.getByTestId("dialog-edit-client").getByLabel("Date of birth")).toHaveValue("");
  });

  test("Create client stays disabled until first name, last name and phone are all filled; nothing is saved", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    await openNewClientDialog(page);

    const submit = page.getByTestId("button-save-client");
    await expect(submit).toBeDisabled();

    await page.getByTestId("input-first-name").fill("Nina");
    await page.getByTestId("input-last-name").fill(last);
    await expect(submit).toBeDisabled(); // phone still missing
    await page.getByTestId("input-phone").fill("07700900222");
    await expect(submit).toBeEnabled();
    await page.getByTestId("input-phone").fill("");
    await expect(submit).toBeDisabled();

    expect(await queryRows(`select id from client_table where surename = $1`, [last])).toHaveLength(0);
  });

  test("an over-long or malformed phone number shows an inline error, keeps Create Client disabled and saves nothing", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    await openNewClientDialog(page);
    await page.getByTestId("input-first-name").fill("Nina");
    await page.getByTestId("input-last-name").fill(last);

    const submit = page.getByTestId("button-save-client");
    const error = page.getByTestId("error-phone");
    await page.getByTestId("input-phone").fill("1".repeat(30));
    await expect(error).toHaveText(PHONE_ERROR_MESSAGE);
    await expect(submit).toBeDisabled();

    await page.getByTestId("input-phone").fill("12345");
    await expect(error).toBeVisible();
    await expect(submit).toBeDisabled();

    // Not 11 digits, or a foreign country code: refused with the same plain message.
    for (const bad of ["0712345678", "071234567890", "+1 415 555 2671"]) {
      await page.getByTestId("input-phone").fill(bad);
      await expect(error).toHaveText(PHONE_ERROR_MESSAGE);
      await expect(submit).toBeDisabled();
    }

    // Typing is capped at 20 characters; 20 digits is still too long, so it stays blocked.
    await page.getByTestId("input-phone").fill("");
    await page.getByTestId("input-phone").pressSequentially("9".repeat(30));
    await expect(page.getByTestId("input-phone")).toHaveValue("9".repeat(20));
    await expect(error).toBeVisible();
    await expect(submit).toBeDisabled();

    // A space after the 5th digit, and +44, are both fine.
    for (const good of ["07700 900222", "+44 7700 900222"]) {
      await page.getByTestId("input-phone").fill(good);
      await expect(error).toHaveCount(0);
      await expect(submit).toBeEnabled();
    }

    expect(await queryRows(`select id from client_table where surename = $1`, [last])).toHaveLength(0);
  });

  test("the API refuses a non-UK or non-11-digit phone on create and on update (400), stores +44 as 0..., and an update that leaves a legacy-format phone alone still works", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    const bad = await page.request.post("/api/v2/neon-clients", { data: { firstName: "Nina", surename: last, phoneNumber: "1".repeat(40) } });
    expect(bad.status()).toBe(400);
    expect(await queryRows(`select id from client_table where surename = $1`, [last])).toHaveLength(0);

    const client = await apiCreateClient(page.request);
    expect((await page.request.patch(`/api/v2/neon-clients/${client.id}`, { data: { phoneNumber: "1".repeat(40) } })).status()).toBe(400);
    expect((await page.request.patch(`/api/v2/neon-clients/${client.id}`, { data: { phoneNumber: "+34 612 345 678" } })).status()).toBe(400);
    expect((await page.request.patch(`/api/v2/neon-clients/${client.id}`, { data: { city: "Leeds" } })).status()).toBe(200);
    expect(await dbClient(client.id)).toMatchObject({ phoneNumber: "07700900111", city: "Leeds" });

    // A changed phone is stored in the 0... form.
    expect((await page.request.patch(`/api/v2/neon-clients/${client.id}`, { data: { phoneNumber: "+44 7700 900333" } })).status()).toBe(200);
    expect(await dbClient(client.id)).toMatchObject({ phoneNumber: "07700900333" });

    // An old-format number already on the client is not re-checked when the phone is sent back unchanged.
    await queryRows(`update client_table set "phoneNumber" = $1 where id = $2`, ["+1 415 555 2671", client.id]);
    const keep = await page.request.patch(`/api/v2/neon-clients/${client.id}`, { data: { phoneNumber: "+1 415 555 2671", city: "York" } });
    expect(keep.status()).toBe(200);
    expect(await dbClient(client.id)).toMatchObject({ phoneNumber: "+1 415 555 2671", city: "York" });
  });

  test("a client holding an older badge outside today's list can still be edited on the client page (the unchanged badge isn't re-sent)", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    await queryRows(`update client_table set badge = $1 where id = $2`, ["Returning Client", client.id]);

    await page.goto(`/clients/${client.id}`);
    await page.getByTestId("client-index-button-edit").click();
    const dialog = page.getByTestId("dialog-edit-client");
    await dialog.getByTestId("input-edit-city").fill("Durham");
    await dialog.getByTestId("button-save-client").click();
    await expectToast(page, "Client updated successfully");
    expect(await dbClient(client.id)).toMatchObject({ city: "Durham", badge: "Returning Client" });
  });

  test("creating a client from an inbox contact uses the same phone rule: a bad number is a 400 and stores nothing, a padded +44 one is saved as 11 digits", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    const contact = unique("ss-contact");
    for (const phoneNumber of ["1".repeat(30), "12345", "+1 415 555 2671", "6f1c2f0e-8c3a-4a39-9d1e-2f6c5b9f7a11", ""]) {
      const res = await page.request.post(`/api/v2/contact-links/${contact}/client`, { data: { firstName: "Nina", surename: last, phoneNumber } });
      expect(res.status(), phoneNumber).toBe(400);
    }
    expect(await queryRows(`select id from client_table where surename = $1`, [last])).toHaveLength(0);

    const ok = await page.request.post(`/api/v2/contact-links/${contact}/client`, { data: { firstName: "Nina", surename: last, phoneNumber: "  +44 7700 900222  " } });
    expect(ok.status()).toBe(201);
    const [row] = await queryRows<{ phoneNumber: string }>(`select "phoneNumber" from client_table where surename = $1`, [last]);
    expect(row.phoneNumber).toBe("07700900222");
  });

  test("the API refuses a client with no first name, no surname or no phone number (400) and stores nothing", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    for (const body of [
      { surename: last, phoneNumber: "07700900333" },
      { firstName: "Nina", phoneNumber: "07700900333" },
      { firstName: "Nina", surename: last },
    ]) {
      const res = await page.request.post("/api/v2/neon-clients", { data: body });
      expect(res.status(), JSON.stringify(body)).toBe(400);
    }
    expect(await queryRows(`select id from client_table where surename = $1`, [last])).toHaveLength(0);
  });

  test("cancelling the dialog saves nothing and a reopened dialog is empty", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    await openNewClientDialog(page);
    await fillRequired(page, last);
    await page.getByTestId("dialog-new-client").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("dialog-new-client")).toBeHidden();
    expect(await queryRows(`select id from client_table where surename = $1`, [last])).toHaveLength(0);

    await page.getByTestId("button-primary-action").click();
    await page.getByTestId("button-primary-action-client").click();
    await expect(page.getByTestId("input-first-name")).toHaveValue("");
    await expect(page.getByTestId("input-phone")).toHaveValue("");
  });

  test("the New Client dialog opens from the All clients page Add Client button and from the header + menu, with every address field visible without expanding anything", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const addressFields = ["input-postcode-search", "button-lookup-postcode", "input-house-number", "input-street", "input-city", "input-postcode", "input-country"];

    await page.goto("/clients/all");
    await page.getByTestId("button-add-client").click();
    const dialog = page.getByTestId("dialog-new-client");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "New client" })).toBeVisible();
    for (const id of addressFields) await expect(dialog.getByTestId(id), id).toBeVisible();
    await expect(page.getByTestId("button-toggle-address")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Create client" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    await page.goto("/pipeline");
    await page.getByTestId("button-primary-action").click();
    await page.getByTestId("button-primary-action-client").click();
    await expect(dialog).toBeVisible();
    for (const id of addressFields) await expect(dialog.getByTestId(id), id).toBeVisible();
  });

  test("creating a client from the header + menu on another page lands on the new client's page", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    await page.goto("/pipeline");
    await page.getByTestId("button-primary-action").click();
    await page.getByTestId("button-primary-action-client").click();
    await expect(page.getByTestId("dialog-new-client")).toBeVisible();
    await fillRequired(page, last);
    await page.getByTestId("button-save-client").click();
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("client-center-header")).toContainText(`Nina ${last}`);
    await expect(page.getByTestId("dialog-new-client")).toBeHidden();
  });

  test("at 360px wide every field and both footer buttons are reachable by scrolling inside the dialog, and nothing overlaps the footer buttons", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    await page.setViewportSize({ width: 360, height: 640 });
    const dialog = await openNewClientDialog(page);

    const box = async (loc: import("@playwright/test").Locator) => (await loc.boundingBox())!;
    const ids = [
      "select-client-type", "select-title", "input-first-name", "input-last-name", "input-phone", "input-email",
      "input-postcode-search", "button-lookup-postcode", "input-house-number", "input-street", "input-city", "input-postcode", "input-country",
    ];
    // The dialog never exceeds the screen.
    // Wait for the open animation to finish (the box stops moving) before measuring.
    let previous = "";
    await expect
      .poll(async () => {
        const now = JSON.stringify(await box(dialog));
        const settled = now === previous;
        previous = now;
        return settled;
      }, { intervals: [120] })
      .toBe(true);
    const frame = await box(dialog);
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(360);
    expect(frame.y + frame.height).toBeLessThanOrEqual(640);

    for (const id of ids) {
      const el = dialog.getByTestId(id);
      await el.scrollIntoViewIfNeeded();
      await expect(el, id).toBeInViewport({ ratio: 1 });
      const b = await box(el);
      const d = await box(dialog);
      expect(b.x, id).toBeGreaterThanOrEqual(d.x);
      expect(b.x + b.width, id).toBeLessThanOrEqual(d.x + d.width + 0.5);
      // The element is what is on top at its centre (not hidden behind the dialog's footer or another control).
      const onTop = await el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        // A disabled button has pointer-events off, so the point resolves to whatever is behind it: accept its own row then.
        const owner = (node as HTMLButtonElement).disabled ? node.parentElement! : node;
        return !!top && owner.contains(top);
      });
      expect(onTop, `${id} is covered`).toBe(true);
    }

    // Both footer buttons are reachable at the bottom, inside the dialog and the screen, and cover no field.
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    const save = dialog.getByTestId("button-save-client");
    await save.scrollIntoViewIfNeeded();
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(save).toBeInViewport({ ratio: 1 });
    const [c, sv, d] = [await box(cancel), await box(save), await box(dialog)];
    for (const b of [c, sv]) {
      expect(b.x).toBeGreaterThanOrEqual(d.x);
      expect(b.x + b.width).toBeLessThanOrEqual(d.x + d.width + 0.5);
      expect(b.y + b.height).toBeLessThanOrEqual(d.y + d.height + 0.5);
    }
    const intersects = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(intersects(c, sv), "Cancel and Create client overlap").toBe(false);
    for (const id of ids) expect(intersects(await box(dialog.getByTestId(id)), c) || intersects(await box(dialog.getByTestId(id)), sv), `${id} overlaps a footer button`).toBe(false);

    // It is the dialog that scrolls, not the page behind it.
    expect(await dialog.evaluate((n) => n.scrollHeight > n.clientHeight)).toBe(true);
  });

  test("postcode lookup fills city, country and postcode from the (fake) postcode service, and says when a postcode is unknown", async ({
    page,
    abortedRequests,
  }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const last = uniqueSurname();
    await openNewClientDialog(page);
    await fillRequired(page, last);

    await page.getByTestId("input-postcode-search").fill("zz9 9zz");
    await page.getByTestId("button-lookup-postcode").click();
    await expect(page.getByText("Postcode not found. Please enter address manually.")).toBeVisible();
    await expect(page.getByTestId("input-city")).toHaveValue("");

    await page.getByTestId("input-postcode-search").fill("ne1 4st");
    await expect(page.getByTestId("input-postcode-search")).toHaveValue("NE1 4ST"); // upper-cased as typed
    await page.getByTestId("button-lookup-postcode").click();
    await expect(page.getByText("Postcode found! Please enter house number and street manually.")).toBeVisible();
    await expect(page.getByTestId("input-city")).toHaveValue(FAKE_POSTCODE.district);
    await expect(page.getByTestId("input-country")).toHaveValue(FAKE_POSTCODE.country);
    await expect(page.getByTestId("input-postcode")).toHaveValue(FAKE_POSTCODE.postcode);

    await page.getByTestId("input-house-number").fill("12");
    await page.getByTestId("input-street").fill("Grey Street");
    await page.getByTestId("button-save-client").click();
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);

    const row = await dbClient(page.url().split("/").pop()!);
    expect(row).toMatchObject({
      houseNumber: "12",
      street: "Grey Street",
      city: FAKE_POSTCODE.district,
      country: FAKE_POSTCODE.country,
      post_code: FAKE_POSTCODE.postcode,
    });
    // Nothing but the postcode lookup left the browser, and that was answered by the fake.
    expect(abortedRequests.filter((r) => !r.ignored)).toEqual([]);
  });

  test("the postcode Find button is disabled while the search box is empty", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    await openNewClientDialog(page);
    await expect(page.getByTestId("button-lookup-postcode")).toBeDisabled();
    await page.getByTestId("input-postcode-search").fill("NE1 4ST");
    await expect(page.getByTestId("button-lookup-postcode")).toBeEnabled();
  });

  test("edits a client from their page: the dialog is prefilled, saving shows a toast and the database changes", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request, { city: "Leeds" });

    await page.goto(`/clients/${client.id}`);
    await expect(page.getByTestId("client-center-header")).toContainText(client.surename);
    await page.getByTestId("client-index-more").click();
    await page.getByTestId("client-index-menu-edit").click();
    const dialog = page.getByTestId("dialog-edit-client");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("input-edit-firstName")).toHaveValue("Cora");
    await expect(dialog.getByTestId("input-edit-city")).toHaveValue("Leeds");

    await dialog.getByTestId("input-edit-firstName").fill("Cordelia");
    await dialog.getByTestId("input-edit-phoneNumber").fill("07700900444");
    await dialog.getByTestId("input-edit-city").fill("York");
    await dialog.getByTestId("button-save-client").click();
    await expectToast(page, "Client updated successfully");
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("client-center-header")).toContainText("Cordelia");

    expect(await dbClient(client.id)).toMatchObject({
      firstName: "Cordelia",
      phoneNumber: "07700900444",
      city: "York",
      surename: client.surename,
    });
  });

  test("the edit dialog flags a changed phone that breaks the rule and will not save it; an unchanged stored number never blocks other edits", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    await page.goto(`/clients/${client.id}`);
    await page.getByTestId("client-index-more").click();
    await page.getByTestId("client-index-menu-edit").click();
    const dialog = page.getByTestId("dialog-edit-client");
    const save = dialog.getByTestId("button-save-client");

    await dialog.getByTestId("input-edit-phoneNumber").fill("1".repeat(30));
    await expect(dialog.getByTestId("error-edit-phone")).toBeVisible();
    await expect(save).toBeDisabled();
    await dialog.getByTestId("input-edit-phoneNumber").fill("07700900111");
    await expect(dialog.getByTestId("error-edit-phone")).toHaveCount(0);
    await expect(save).toBeEnabled();
    expect(await dbClient(client.id)).toMatchObject({ phoneNumber: "07700900111" });
  });

  test("the edit dialog will not save with the first name, surname or phone cleared", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    await page.goto(`/clients/${client.id}`);
    await page.getByTestId("client-index-more").click();
    await page.getByTestId("client-index-menu-edit").click();
    const dialog = page.getByTestId("dialog-edit-client");
    const save = dialog.getByTestId("button-save-client");
    for (const field of ["input-edit-firstName", "input-edit-surename", "input-edit-phoneNumber"]) {
      const input = dialog.getByTestId(field);
      const before = await input.inputValue();
      await input.fill("");
      await expect(save, field).toBeDisabled();
      await input.fill(before);
      await expect(save, field).toBeEnabled();
    }
  });

  test("two clients with the same phone number are both accepted (no duplicate block); only an org admin can see the duplicate group", async ({
    page,
  }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const phone = `07${Math.floor(100000000 + Math.random() * 899999999)}`;
    const a = await apiCreateClient(page.request, { phoneNumber: phone });
    const b = await apiCreateClient(page.request, { phoneNumber: phone });
    expect(a.id).not.toBe(b.id);

    const key = phone.replace(/\D/g, "").slice(-9);
    // An agent cannot open duplicate resolution.
    expect((await page.request.get(`/api/v2/neon-clients/duplicates/phone/${key}`)).status()).toBe(403);

    await signIn(page, agency.adminEmail);
    const group = await dataOf<{ clients: { id: string }[] }>(await page.request.get(`/api/v2/neon-clients/duplicates/phone/${key}`));
    expect(group.clients.map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
  });

  test("another agency gets 404 for a client: opening, editing, merging and deleting are all refused, and its list does not show them", async ({
    page,
    playwright,
    baseURL,
  }) => {
    const agency = await seedDealsAgency();
    const other = await seedAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);

    // Positive control: the owning agency finds this very client by the same search the outsider will use.
    const own = await dataOf<{ clients: { id: string }[] }>(await page.request.get(`/api/v2/neon-clients?search=${client.surename}`));
    expect(own.clients.map((c) => c.id)).toEqual([client.id]);

    const outsider = await playwright.request.newContext({ baseURL: baseURL!, extraHTTPHeaders: { "X-Forwarded-For": "10.9.9.9" } });
    await expectLoginOk(outsider, other.adminEmail);
    expect((await outsider.get(`/api/v2/neon-clients/${client.id}`)).status()).toBe(404);
    expect((await outsider.patch(`/api/v2/neon-clients/${client.id}`, { data: { city: "Hacked" } })).status()).toBe(404);
    expect((await outsider.delete(`/api/v2/neon-clients/${client.id}`)).status()).toBe(404);
    const mine = await apiCreateClient(outsider);
    expect((await outsider.post(`/api/v2/neon-clients/${client.id}/merge`, { data: { targetId: mine.id } })).status()).toBe(404);
    const list = await dataOf<{ clients: { id: string }[] }>(await outsider.get(`/api/v2/neon-clients?search=${client.surename}`));
    expect(list.clients).toEqual([]);
    expect((await dbClient(client.id)).city).toBeNull();
    await outsider.dispose();

    // On screen. The owner sees the client's name (control)...
    await page.goto(`/clients/${client.id}`);
    await expect(page.getByTestId("client-center-header")).toContainText(client.surename);

    // ...and the outsider's page has finished loading (the client request came back 404) and shows no name.
    // Leave the owner's page first: requests it already sent would otherwise come back 200 after the
    // session swap and be mistaken for the outsider's lookup.
    await page.goto("about:blank");
    await signIn(page, other.adminEmail);
    const lookup = page.waitForResponse((r) => r.url().includes(`/api/v2/neon-clients/${client.id}`) && r.request().method() === "GET");
    await page.goto(`/clients/${client.id}`);
    expect((await lookup).status()).toBe(404);
    await expect(page.getByText(client.surename)).toHaveCount(0);
  });

  test("merging moves the duplicate's deals to the kept client, archives the duplicate and lands on the kept client's page", async ({
    page,
  }) => {
    const agency = await seedDealsAgency();
    const agentId = await signIn(page, agency.agentEmail);
    const source = await apiCreateClient(page.request, { firstName: "Dupe", surename: uniqueSurname() });
    const target = await apiCreateClient(page.request, { firstName: "Keeper", surename: uniqueSurname() });
    const deal = await apiCreateEnquiry(page.request, agency, source.id, agentId, { title: "Dupe trip" });
    // Control: before the merge the same search finds the duplicate.
    const before = await dataOf<{ clients: { id: string }[] }>(await page.request.get(`/api/v2/neon-clients?search=${source.surename}`));
    expect(before.clients.map((c) => c.id)).toEqual([source.id]);

    await page.goto(`/clients/${source.id}`);
    await page.getByTestId("client-index-more").click();
    await page.getByTestId("client-index-button-merge").click();
    await expect(page.getByTestId("dialog-merge-client")).toBeVisible();
    await expect(page.getByTestId("button-merge-confirm")).toBeDisabled();
    await page.getByTestId("input-merge-target-search").fill(target.surename);
    await page.getByTestId(`merge-target-option-${target.id}`).click();
    await page.getByTestId("button-merge-confirm").click();
    await expectToast(page, "Clients merged successfully");

    await expect(page).toHaveURL(new RegExp(`/clients/${target.id}$`));
    const [txn] = await queryRows<{ client_id: string }>(`select client_id from transaction where id = $1`, [deal.transactionId]);
    expect(txn.client_id).toBe(target.id);
    expect(await dbClient(source.id)).toMatchObject({ status: "merged", mergedIntoId: target.id });
    expect(await dbClient(target.id)).toMatchObject({ status: "active" });
    // The duplicate no longer shows in the client search.
    const list = await dataOf<{ clients: { id: string }[] }>(await page.request.get(`/api/v2/neon-clients?search=${source.surename}`));
    expect(list.clients.map((c) => c.id)).not.toContain(source.id);
  });

  test("merging a client into itself, or using an already merged client as source or target, is refused (400)", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const a = await apiCreateClient(page.request);
    const b = await apiCreateClient(page.request);
    const c = await apiCreateClient(page.request);
    expect((await page.request.post(`/api/v2/neon-clients/${a.id}/merge`, { data: { targetId: a.id } })).status()).toBe(400);
    expect((await page.request.post(`/api/v2/neon-clients/${a.id}/merge`, { data: { targetId: b.id } })).status()).toBe(200);
    // a is now merged: it cannot be a source again, nor a target.
    expect((await page.request.post(`/api/v2/neon-clients/${a.id}/merge`, { data: { targetId: c.id } })).status()).toBe(400);
    expect((await page.request.post(`/api/v2/neon-clients/${c.id}/merge`, { data: { targetId: a.id } })).status()).toBe(400);
  });

  test("control: after a merge the duplicate reads as merged, and editing an ordinary client still works", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const source = await apiCreateClient(page.request);
    const target = await apiCreateClient(page.request);
    expect((await page.request.post(`/api/v2/neon-clients/${source.id}/merge`, { data: { targetId: target.id } })).status()).toBe(200);
    expect(await dbClient(source.id)).toMatchObject({ status: "merged", mergedIntoId: target.id });
    const ok = await page.request.patch(`/api/v2/neon-clients/${target.id}`, { data: { city: "Edited active" } });
    expect(ok.status()).toBe(200);
    expect((await dbClient(target.id)).city).toBe("Edited active");
  });

  // The merge set-up is proven by the control test above, which runs the identical steps and must pass.
  test("a merged client cannot be edited (400) and is left unchanged", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const source = await apiCreateClient(page.request);
    const target = await apiCreateClient(page.request);
    await page.request.post(`/api/v2/neon-clients/${source.id}/merge`, { data: { targetId: target.id } });

    const res = await page.request.patch(`/api/v2/neon-clients/${source.id}`, { data: { city: "Edited after merge" } });
    expect(res.status()).toBe(400);
    expect((await dbClient(source.id)).city).toBeNull();
  });

  test("a read-only role (social media manager) cannot create a client", async ({ page }) => {
    const agency = await seedDealsAgency();
    const smm = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "social_media_manager" });
    await signIn(page, smm.email);
    const res = await page.request.post("/api/v2/neon-clients", { data: { firstName: "No", surename: uniqueSurname(), phoneNumber: "07700900555" } });
    expect(res.status()).toBe(403);
  });
});
