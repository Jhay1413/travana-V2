/**
 * One new-ticket form everywhere: raising a ticket from a client's booking opens the Tickets-centre form with the client and
 * the holiday already filled in, and the ticket is then listed. Also the scope rule: "My tickets" is only what is assigned to
 * me, "Raised by me" is every ticket I created, so reassigning one moves it out of the first and leaves it in the second.
 */
import { apiCreateClient, openActionsMenu, openHoliday } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { bookedDeal, quoteDeal } from "../helpers/pipeline";
import { queryRows } from "../helpers/seed";
import { chooseOption } from "../helpers/ui";
import { apiCreateTicket, dbTicket, openQueue, signIn, ticketSubject, workWorld } from "../helpers/work";

const rowOf = (page: import("@playwright/test").Page, id: string) => page.getByTestId(`ticket-row-${id}`);

test.describe("raising a ticket from a client's booking", () => {
  test("the new form opens with the client and the holiday filled in, saves them, and the holiday's Tickets tab lists it", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const client = await apiCreateClient(page.request);
    const board = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
    const booked = await bookedDeal(page.request, board, { title: "Ticket from booking" });
    const [{ id: bookingId }] = await queryRows<{ id: string }>(`select id from booking_table where transaction_id = $1`, [booked.transactionId]);
    const subject = ticketSubject("From booking");

    await openHoliday(page, client.id, "booking", bookingId);
    await openActionsMenu(page);
    await page.getByTestId("booking-create-ticket").click();

    const dialog = page.getByTestId("create-ticket-dialog");
    await expect(dialog).toBeVisible();
    // Client pre-filled, and the holiday picker already holds this booking rather than the "no holiday" prompt.
    await expect(dialog.getByTestId("ticket-linked-client")).toContainText(client.surename);
    await expect(dialog.getByTestId("select-booking")).not.toContainText(/Select a holiday|No holiday/);

    await dialog.getByTestId("input-subject").fill(subject);
    await chooseOption(page, dialog.getByTestId("select-user"), "Bea Agentb");
    await dialog.getByTestId("button-create-ticket").click();
    await expect(dialog).toBeHidden();

    const [row] = await queryRows<{ id: string }>(`select id from tickets where subject = $1`, [subject]);
    expect(await dbTicket(row.id)).toMatchObject({
      client_id: client.id,
      transaction_id: booked.transactionId,
      assigned_to: w.agentB.id,
      user_id: w.agent.id,
    });

    // The holiday's Tickets tab refreshed without a reload and lists the new ticket.
    await page.getByTestId("holiday-activity-tab-tickets").click();
    await expect(page.getByTestId(`holiday-ticket-${row.id}`)).toBeVisible();
  });
});

test.describe("every ticket entry point on a client opens the one new ticket dialog with the client filled in", () => {
  async function expectNewTicketDialog(page: import("@playwright/test").Page, surname: string) {
    const dialog = page.getByTestId("create-ticket-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "New ticket" })).toBeVisible();
    await expect(dialog.getByTestId("ticket-linked-client")).toContainText(surname);
    // Nothing of the old client-page ticket form is on screen.
    await expect(page.getByRole("dialog")).toHaveCount(1);
  }

  test("the client page Tickets tab New ticket button, and the + menu Ticket item", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const client = await apiCreateClient(page.request);

    await page.goto(`/clients/${client.id}`);
    await page.getByTestId("client-index-tab-tickets").click();
    await page.getByTestId("button-client-ticket-create").click();
    await expectNewTicketDialog(page, client.surename);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("create-ticket-dialog")).toBeHidden();

    await page.getByTestId("client-index-create").click();
    await page.getByTestId("client-index-create-ticket").click();
    await expectNewTicketDialog(page, client.surename);
  });

  test("a quote's actions menu Ticket item, and the holiday activity card's Raise a ticket, with the holiday already chosen", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const client = await apiCreateClient(page.request);
    const board = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
    const deal = await quoteDeal(page.request, board, { title: "Ticket from quote" });

    await openHoliday(page, client.id, "quote", deal.entityId);
    await openActionsMenu(page);
    await page.getByRole("menuitem", { name: "Ticket", exact: true }).click();
    await expectNewTicketDialog(page, client.surename);
    await expect(page.getByTestId("create-ticket-dialog").getByTestId("select-booking")).not.toContainText(/Select a holiday|No holiday/);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("create-ticket-dialog")).toBeHidden();

    await page.getByTestId("holiday-activity-tab-tickets").click();
    await page.getByTestId("button-activity-raise-ticket").click();
    await expectNewTicketDialog(page, client.surename);
    await expect(page.getByTestId("create-ticket-dialog").getByTestId("select-booking")).not.toContainText(/Select a holiday|No holiday/);
  });
});

test.describe("My tickets and Raised by me after a reassignment", () => {
  test("handing a ticket to someone else takes it out of My tickets and keeps it under Raised by me", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const ticket = await apiCreateTicket(page.request, { subject: ticketSubject("To hand on"), type: "Build", assignedTo: w.agent.id });

    await openQueue(page, { view: "list" });
    await expect(rowOf(page, ticket.id)).toBeVisible(); // assigned to me: under My tickets
    await page.getByTestId("ticket-scope-raised").click();
    await expect(rowOf(page, ticket.id)).toBeVisible(); // and I raised it

    await page.goto(`/tickets/${ticket.id}`);
    await expect(page.getByTestId("ticket-centre-header")).toBeVisible();
    await page.getByTestId("ticket-reassign").click();
    await page.getByTestId(`ticket-reassign-${w.agentB.id}`).click();
    await expect(page.getByTestId("ticket-reassign")).toContainText("Bea Agentb");
    await expect.poll(async () => (await dbTicket(ticket.id)).assigned_to).toBe(w.agentB.id);

    await openQueue(page, { view: "list" });
    await page.getByTestId("ticket-scope-mine").click();
    await expect(rowOf(page, ticket.id)).toHaveCount(0);
    await page.getByTestId("ticket-scope-raised").click();
    await expect(rowOf(page, ticket.id)).toBeVisible();
  });
});
