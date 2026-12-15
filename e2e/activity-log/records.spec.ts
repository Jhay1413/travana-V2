import { apiCreateClient, apiCreateQuoteDeal, dataOf, signIn, uniqueSurname } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { fetchActivity, waitForActivity } from "../helpers/activity-log";
import { seedDealsAgency } from "../helpers/seed";

/**
 * What people do in the app reaches the agency's audit log: creating and editing a client, a deal and a quote, deleting a quote,
 * and exporting from Trip Explorer. The rows carry ids, labels and counts, never contents.
 */
test.describe("audit log: records", () => {
  test("creating and editing a client appears with the person who did it", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedDealsAgency();
    const agentId = await signIn(page, agency.agentEmail);
    const surname = uniqueSurname();
    const client = await apiCreateClient(page.request, { surename: surname });
    expect((await page.request.patch(`/api/v2/neon-clients/${client.id}`, { data: { city: "Leeds" } })).status()).toBe(200);

    await signIn(page, agency.adminEmail);
    const created = await waitForActivity(page, { action: "client.create", q: surname }, () => true, "the client.create row");
    expect(created).toMatchObject({ orgId: agency.orgId, actorUserId: agentId, actorName: "Ann Agent", category: "Clients", entityType: "client", entityId: client.id });
    expect(created.entityLabel).toContain(surname);
    const edited = await waitForActivity(page, { action: "client.update", q: surname }, () => true, "the client.update row");
    expect(edited).toMatchObject({ actorUserId: agentId, entityId: client.id, metadata: { fields: ["city"] } });
  });

  test("a deal with a quote, then edits to the quote and the deal, then deleting the quote", async ({ page }) => {
    const agency = await seedDealsAgency();
    const agentId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const deal = await apiCreateQuoteDeal(page.request, agency, client.id, agentId);
    // A second quote on the deal, so deleting it needs no replacement primary.
    const extra = await dataOf<{ id: string }>(
      await page.request.post("/api/v2/quotes", { data: { transaction_id: deal.transactionId, isQuoteCopy: true, holiday_type_id: agency.ref.packageType, travel_date: "2027-06-14", quote_type: "manual", num_of_nights: 7, adult: 2, child: 0, infant: 0, sales_price: "1000.00", package_commission: "100.00", discounts: "0", service_charge: "0", title: "Second option", main_tour_operator_id: agency.ref.operator, quote_status: "quoted" } }),
      201,
    );

    await signIn(page, agency.adminEmail);
    expect((await page.request.patch(`/api/v2/quotes/${deal.quoteId}`, { data: { title: "Edited by the owner" } })).status()).toBe(200);
    expect((await page.request.patch(`/api/v2/transactions/${deal.transactionId}/priority`, { data: { priority: "high" } })).status()).toBe(200);
    expect((await page.request.delete(`/api/v2/quotes/${extra.id}`)).status()).toBeLessThan(300);

    const dealCreated = await waitForActivity(page, { action: "deal.create" }, (i) => i.entityId === deal.transactionId, "the deal.create row");
    expect(dealCreated).toMatchObject({ orgId: agency.orgId, actorUserId: agentId, category: "Deals" });
    await waitForActivity(page, { action: "quote.create" }, (i) => i.entityId === deal.quoteId, "the quote.create row");
    await waitForActivity(page, { action: "quote.create" }, (i) => i.entityId === extra.id, "the second quote.create row");
    const quoteEdited = await waitForActivity(page, { action: "quote.update" }, (i) => i.entityId === deal.quoteId, "the quote.update row");
    expect(quoteEdited).toMatchObject({ actorUserId: agency.adminId, actorName: "Olive Owner", category: "Quotes" });
    const dealEdited = await waitForActivity(page, { action: "deal.update" }, (i) => i.entityId === deal.transactionId, "the deal.update row");
    expect(dealEdited.metadata).toMatchObject({ fields: ["priority"] });
    await waitForActivity(page, { action: "quote.delete" }, (i) => i.entityId === extra.id, "the quote.delete row");
  });

  test("an enquiry deal is logged as a deal and an enquiry; moving it to another agent is logged as a reassign", async ({ page }) => {
    const agency = await seedDealsAgency();
    const agentId = await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const created = await dataOf<{ transaction: { id: string }; enquiry: { id: string } }>(
      await page.request.post("/api/v2/transactions", { data: { client_id: client.id, user_id: agentId, enquiry: { title: "Enquiry for the log", holiday_type_id: agency.ref.packageType, travel_date: "2027-06-14", adults: 2, children: 0, infants: 0, no_of_nights: 7, status: "ACTIVE" } } }),
      201,
    );

    await signIn(page, agency.adminEmail);
    expect((await page.request.patch(`/api/v2/transactions/${created.transaction.id}`, { data: { user_id: agency.adminId } })).status()).toBe(200);

    await waitForActivity(page, { action: "enquiry.create" }, (i) => i.entityId === created.enquiry.id, "the enquiry.create row");
    await waitForActivity(page, { action: "deal.create" }, (i) => i.entityId === created.transaction.id && i.metadata?.stage === "enquiry", "the deal.create row");
    const moved = await waitForActivity(page, { action: "deal.reassign" }, (i) => i.entityId === created.transaction.id, "the deal.reassign row");
    expect(moved.metadata).toMatchObject({ fromUserId: agentId, toUserId: agency.adminId });
  });

  test("a Trip Explorer export is logged with its row count and nothing from the rows", async ({ page }) => {
    const agency = await seedDealsAgency();
    const agentId = await signIn(page, agency.agentEmail);
    const surname = uniqueSurname();
    const client = await apiCreateClient(page.request, { surename: surname });
    await apiCreateQuoteDeal(page.request, agency, client.id, agentId);

    await signIn(page, agency.adminEmail);
    const res = await page.request.get("/api/v2/trip-explorer/export");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    const row = await waitForActivity(page, { action: "export.csv" }, (i) => i.entityType === "trip-explorer", "the export row");
    expect(row).toMatchObject({ orgId: agency.orgId, actorUserId: agency.adminId, category: "Exports" });
    expect(row.metadata).toMatchObject({ rows: expect.any(Number) });
    expect(JSON.stringify(row)).not.toContain(surname);
  });

  test("everything is newest first and a text search finds a row by its label", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const surname = uniqueSurname();
    await apiCreateClient(page.request, { surename: surname });
    await signIn(page, agency.adminEmail);
    await waitForActivity(page, { q: surname }, () => true, "a row found by search");
    const all = await fetchActivity(page);
    const times = all.items.map((i) => new Date(i.createdAt).getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
    expect((await fetchActivity(page, { q: "%" })).total).toBe(0);
  });
});
