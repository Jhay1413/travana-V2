import { expect, expectToast, test } from "../helpers/fixtures";
import { apiCreateTask, dbTask } from "../helpers/work";
import { boardWorld, card, openBoard, quoteDeal } from "../helpers/pipeline";

test.describe("editing a task from the pipeline", () => {
  test("the drawer's pencil opens the full task and saving a new title keeps its description", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await quoteDeal(page.request, w);
    const task = await apiCreateTask(page.request, {
      title: "Chase the deposit",
      description: "Customer asked for a call after 5pm",
      userId: w.userId,
      entityType: "quote",
      entityId: deal.entityId,
      dueDate: new Date(Date.now() + 86_400_000).toISOString(),
    });

    await openBoard(page);
    await card(page, deal.transactionId).click();
    const drawer = page.getByTestId("transaction-detail-panel");
    await expect(drawer.getByTestId("drawer-next-task")).toContainText("Chase the deposit");
    await drawer.getByTestId("drawer-next-task-edit").click();

    const dialog = page.getByTestId("dialog-edit-task");
    await expect(dialog).toBeVisible();
    // The slim pipeline payload has no description: the dialog must have loaded the full task.
    await expect(dialog.getByTestId("input-edit-task-description")).toHaveValue("Customer asked for a call after 5pm");
    await dialog.getByTestId("input-edit-task-title").fill("Chase the deposit today");
    await dialog.getByTestId("button-confirm-edit-task").click();
    await expectToast(page, "Task updated");

    const row = await dbTask(task.id);
    expect(row.title).toBe("Chase the deposit today");
    expect(row.description).toBe("Customer asked for a call after 5pm");
    await expect(drawer.getByTestId("drawer-next-task")).toContainText("Chase the deposit today");
  });

  test("the card's pencil edits the same task without opening the drawer", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await quoteDeal(page.request, w);
    const task = await apiCreateTask(page.request, {
      title: "Send brochure",
      description: "Keep this note",
      userId: w.userId,
      entityType: "quote",
      entityId: deal.entityId,
      dueDate: new Date(Date.now() + 86_400_000).toISOString(),
    });

    await openBoard(page);
    await page.getByTestId(`next-task-${deal.transactionId}-edit`).click();
    await expect(page.getByTestId("transaction-detail-panel")).toHaveCount(0);
    const dialog = page.getByTestId("dialog-edit-task");
    await expect(dialog.getByTestId("input-edit-task-description")).toHaveValue("Keep this note");
    await dialog.getByTestId("button-confirm-edit-task").click();
    await expectToast(page, "Task updated");
    expect((await dbTask(task.id)).description).toBe("Keep this note");
  });
});
