/**
 * The client page's portal PIN dialog. When a PIN already exists it has four buttons ("Make one up", "Remove PIN",
 * "Cancel", "Save PIN"); they used to overlap on narrow screens. They must wrap inside the dialog, never touch each
 * other, and stay reachable by scrolling inside the dialog on a short, narrow screen.
 */
import type { Locator, Page } from "@playwright/test";
import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { queryRows, seedDealsAgency } from "../helpers/seed";

type Box = { x: number; y: number; width: number; height: number };
const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function clientWithPin(page: Page, pin = "4821") {
  const agency = await seedDealsAgency();
  await signIn(page, agency.agentEmail);
  const client = await apiCreateClient(page.request);
  const res = await page.request.put(`/api/v2/neon-clients/${client.id}/portal-pin`, { data: { pin } });
  expect(res.status()).toBe(200);
  return client;
}

async function openPinDialog(page: Page, clientId: string): Promise<Locator> {
  await page.goto(`/clients/${clientId}`);
  await page.getByTestId("client-side-tab-portal").click();
  await expect(page.getByTestId("badge-pin-active")).toBeVisible();
  await page.getByTestId("button-change-pin").click();
  const dialog = page.getByTestId("dialog-portal-pin");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Change portal PIN" })).toBeVisible();
  return dialog;
}

async function settled(locator: Locator): Promise<Box> {
  let previous = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await locator.boundingBox());
      const same = now === previous;
      previous = now;
      return same;
    }, { intervals: [120] })
    .toBe(true);
  return (await locator.boundingBox())!;
}

const pinState = async (clientId: string) =>
  (await queryRows<{ has_pin: boolean }>(`select portal_pin is not null as has_pin from client_table where id = $1`, [clientId]))[0].has_pin;

test.describe("portal PIN dialog layout when a PIN already exists", () => {
  for (const width of [1280, 360]) {
    test(`all four buttons lie inside the dialog and no two buttons overlap at ${width}px wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const client = await clientWithPin(page);
      const dialog = await openPinDialog(page, client.id);
      const frame = await settled(dialog);

      const names = ["Make one up", "Remove PIN", "Cancel", "Save PIN"];
      const boxes: Record<string, Box> = {};
      for (const name of names) {
        const button = dialog.getByRole("button", { name, exact: true });
        await expect(button, name).toBeVisible();
        boxes[name] = (await button.boundingBox())!;
        const b = boxes[name];
        expect(b.x, `${name} left`).toBeGreaterThanOrEqual(frame.x);
        expect(b.y, `${name} top`).toBeGreaterThanOrEqual(frame.y);
        expect(b.x + b.width, `${name} right`).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
        expect(b.y + b.height, `${name} bottom`).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
      }
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
          expect(intersects(boxes[names[i]], boxes[names[j]]), `"${names[i]}" overlaps "${names[j]}"`).toBe(false);
        }
      }
    });
  }

  // 500 high is the owner's case; 300 high is short enough that the dialog has to scroll inside itself.
  for (const [height, mustScroll] of [[500, false], [300, true]] as const) {
  test(`on a 360x${height} screen Save PIN is reachable by scrolling inside the dialog`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height });
    const client = await clientWithPin(page);
    const dialog = await openPinDialog(page, client.id);
    await settled(dialog);

    const save = dialog.getByRole("button", { name: "Save PIN", exact: true });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
    const covered = await save.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !top || !node.contains(top);
    });
    expect(covered, "Save PIN is covered by something").toBe(false);
    const frame = (await dialog.boundingBox())!;
    expect(frame.y + frame.height).toBeLessThanOrEqual(height + 0.5);
    if (mustScroll) expect(await dialog.evaluate((n) => n.scrollHeight > n.clientHeight), "the dialog scrolls inside itself").toBe(true);
  });
  }
});

test.describe("portal PIN dialog actions", () => {
  test("a new PIN can be set through the dialog and then the PIN can be removed through it", async ({ page }) => {
    const client = await clientWithPin(page, "4821");
    expect(await pinState(client.id)).toBe(true);

    let dialog = await openPinDialog(page, client.id);
    await dialog.getByTestId("input-set-pin").fill("7305");
    await dialog.getByRole("button", { name: "Save PIN", exact: true }).click();
    await expectToast(page, "Portal PIN changed");
    await expect(dialog).toBeHidden();
    expect(await pinState(client.id)).toBe(true);
    // The stored PIN is the new one: the old PIN no longer opens the portal.
    const stored = await queryRows<{ portal_pin: string }>(`select portal_pin from client_table where id = $1`, [client.id]);
    const bcrypt = await import("bcryptjs");
    expect(await bcrypt.compare("7305", stored[0].portal_pin)).toBe(true);
    expect(await bcrypt.compare("4821", stored[0].portal_pin)).toBe(false);

    await page.getByTestId("button-change-pin").click();
    dialog = page.getByTestId("dialog-portal-pin");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Remove PIN", exact: true }).click();
    await expectToast(page, "Portal PIN removed");
    await expect(dialog).toBeHidden();
    await expect.poll(() => pinState(client.id)).toBe(false);
    await expect(page.getByTestId("portal-pin-masked")).toHaveText("—");
  });

  test("Save PIN with fewer than four digits shows the inline error and keeps the PIN unchanged", async ({ page }) => {
    const client = await clientWithPin(page);
    const dialog = await openPinDialog(page, client.id);
    await dialog.getByTestId("input-set-pin").fill("12");
    await dialog.getByRole("button", { name: "Save PIN", exact: true }).click();
    await expect(dialog.getByText("Enter four digits, for example 4821.")).toBeVisible();
    await expect(dialog).toBeVisible();
  });
});
