import { dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import { dealOf, openTripExplorer, seedTripWorld, TE_API, visibleRowIds, visibleTo, type TripWorld } from "../helpers/trip-explorer";

/**
 * Who may open Trip Explorer and what each person sees. Staff open it (owner, shop manager, agent, homeworker); the referral agent
 * and the social media manager cannot open the page (the referral agent is refused on every endpoint; the social media manager,
 * a read-only role on client data, may not write). Visibility is the old Opportunities rule: the owner sees
 * the whole agency, a shop sees its own shop, a homeworker only their own work, and nobody sees another agency. Each deal is ONE row,
 * at the stage it is in now.
 */
test.describe("Trip Explorer: who may open it and what they see", () => {
  const shared = sharedWorld(seedTripWorld, async (page, w) => {
    await signIn(page, w.agency.adminEmail);
  });

  const STAFF = [
    { who: "owner", email: (w: TripWorld) => w.agency.adminEmail, sees: "owner" },
    { who: "shop manager", email: (w: TripWorld) => w.managerEmail, sees: "manager" },
    { who: "agent", email: (w: TripWorld) => w.people.ann.email, sees: "ann" },
    { who: "agent of the other shop", email: (w: TripWorld) => w.people.sam.email, sees: "sam" },
    { who: "homeworker", email: (w: TripWorld) => w.people.hana.email, sees: "hana" },
  ] as const;

  for (const s of STAFF) {
    test(`the ${s.who} opens /trip-explorer and sees exactly their deals, one row each`, { tag: s.who === "owner" ? "@smoke" : undefined }, async ({ page }) => {
      const w = await shared.use(page);
      await openTripExplorer(page, s.email(w));
      await expect(page).toHaveURL(/\/trip-explorer$/);
      await expect(page.getByRole("heading", { name: "Trip Explorer", level: 1 })).toBeVisible();
      const expected = visibleTo(w, s.sees);
      await expect(page.getByTestId("tile-trip-all")).toContainText(String(expected.length));
      await expect.poll(async () => (await visibleRowIds(page)).sort()).toEqual(expected.map((d) => d.rowId).sort());
      // Nothing from another agency, and nothing a different shop owns.
      await expect(page.getByText(w.foreign.clientName)).toHaveCount(0);
    });
  }

  test("an agent does not see the other shop's deal, the owner does", async ({ page }) => {
    const w = await shared.use(page);
    const sam = dealOf(w, "sam-quote");
    await openTripExplorer(page, w.people.ann.email);
    await expect(page.getByTestId(`row-trip-${sam.rowId}`)).toHaveCount(0);
    await page.getByTestId("input-trip-search").fill(sam.clientName);
    await expect(page.getByTestId("state-trip-empty")).toBeVisible();
    await expect(page.getByTestId("state-trip-empty")).toHaveText("Nothing matches these filters.");
    // The same deal through the API is not there either.
    const items = await dataOf<{ total: number }>(await page.request.get(`${TE_API}/items?q=${encodeURIComponent(sam.clientName)}`));
    expect(items.total).toBe(0);

    await openTripExplorer(page, w.agency.adminEmail);
    await expect(page.getByTestId(`row-trip-${sam.rowId}`)).toBeVisible();
  });

  test("the subtitle says 'Every enquiry...' for people who see the team and 'Your enquiries...' for a homeworker", async ({ page }) => {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    await expect(page.getByTestId("text-trip-subtitle")).toHaveText("Every enquiry, quote and booking across the agency. Filter, group, sort and save the views you use.");
    await openTripExplorer(page, w.people.hana.email);
    await expect(page.getByTestId("text-trip-subtitle")).toHaveText("Your enquiries, quotes and bookings.");
  });

  test("a deal is one row at the stage it is in now: a converted quote shows as its booking only, a lost quote is a quote marked Lost", async ({ page }) => {
    const w = await shared.use(page);
    await openTripExplorer(page, w.agency.adminEmail);
    const items = await dataOf<{ items: { transactionId: string; kind: string; status: string }[]; total: number }>(await page.request.get(`${TE_API}/items?pageSize=100`));
    expect(items.total).toBe(w.deals.length);
    const perDeal = new Map<string, number>();
    for (const row of items.items) perDeal.set(row.transactionId, (perDeal.get(row.transactionId) ?? 0) + 1);
    expect([...perDeal.values()].every((n) => n === 1), "every deal appears once").toBe(true);
    const booked = dealOf(w, "ann-book");
    expect(items.items.find((r) => r.transactionId === booked.transactionId)).toMatchObject({ kind: "booking", status: "booking:BOOKED" });
    const lost = dealOf(w, "ann-lost");
    expect(items.items.find((r) => r.transactionId === lost.transactionId)).toMatchObject({ kind: "quote", status: "quote:lost" });
    // On screen: the booking row carries its reference, the lost quote reads Lost.
    await expect(page.getByTestId(`row-trip-${booked.rowId}`)).toContainText(`${booked.reference} · ${booked.title}`);
    await expect(page.getByTestId(`row-trip-${lost.rowId}`)).toContainText("Lost");
  });
});

test.describe("Trip Explorer: people who are refused", () => {
  const UUID = "00000000-0000-4000-8000-000000000001";
  const CALLS: { method: "get" | "post" | "delete"; url: string; data?: unknown }[] = [
    { method: "get", url: `${TE_API}/items` },
    { method: "get", url: `${TE_API}/summary` },
    { method: "get", url: `${TE_API}/board` },
    { method: "get", url: `${TE_API}/calendar` },
    { method: "get", url: `${TE_API}/options` },
    { method: "get", url: `${TE_API}/export` },
    { method: "get", url: `${TE_API}/views` },
    { method: "post", url: `${TE_API}/views`, data: { name: "x", filters: {} } },
    { method: "delete", url: `${TE_API}/views/${UUID}` },
    { method: "post", url: `${TE_API}/reassign`, data: { transactionIds: [UUID], agentId: "x" } },
  ];

  const shared = sharedWorld(
    (page) => seedTripWorld(page, ["ann-quote"]),
    async (page, w) => {
      await signIn(page, w.agency.adminEmail);
    },
  );

  for (const who of ["referral agent", "social media manager"] as const) {
    test(`the ${who} cannot open /trip-explorer (Access denied) and the page never appears`, async ({ page }) => {
      const w = await shared.use(page);
      await signIn(page, who === "referral agent" ? w.referralEmail : w.smmEmail);
      await page.goto("/trip-explorer");
      await expect(page.getByRole("heading", { name: /Access denied/ })).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId("page-trip-explorer")).toHaveCount(0);
    });

    test(`the ${who} is refused (403) on every Trip Explorer write${who === "referral agent" ? " and read" : ""}`, async ({ page }) => {
      const w = await shared.use(page);
      await expectLoginOk(page.request, who === "referral agent" ? w.referralEmail : w.smmEmail);
      // The social media manager is a read-only role on client data (block-read-only-roles.ts, owner decision): it has no page
      // here, and may not write, but its GET calls answer exactly as they did on the old /opportunities endpoints. The referral
      // agent is refused at the mount, so every call is refused.
      const refused = who === "referral agent" ? CALLS : CALLS.filter((c) => c.method !== "get");
      for (const c of refused) {
        const res = await page.request[c.method](c.url, c.data === undefined ? {} : { data: c.data });
        expect(res.status(), `${who}: ${c.method.toUpperCase()} ${c.url} -> ${await res.text()}`).toBe(403);
      }
    });
  }

  test("control: an agent gets through on the same read calls (so the 403s mean something)", async ({ page }) => {
    const w = await shared.use(page);
    await expectLoginOk(page.request, w.people.ann.email);
    for (const c of CALLS.filter((x) => x.method === "get")) {
      const res = await page.request.get(c.url);
      expect(res.status(), `${c.url} -> ${await res.text()}`).toBe(200);
    }
  });

  test("/opportunities sends the owner to /trip-explorer, and a referral agent ends on Access denied", async ({ page }) => {
    const w = await shared.use(page);
    await signIn(page, w.agency.adminEmail);
    await page.goto("/opportunities");
    await expect(page).toHaveURL(/\/trip-explorer$/, { timeout: 90_000 });
    await expect(page.getByTestId("page-trip-explorer")).toBeVisible();
    await signIn(page, w.referralEmail);
    await page.goto("/opportunities");
    await expect(page.getByRole("heading", { name: /Access denied/ })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("page-trip-explorer")).toHaveCount(0);
  });
});
