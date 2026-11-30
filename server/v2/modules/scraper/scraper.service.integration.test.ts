import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { aiUsageEvent } from "@shared/schema";
import { truncateAll, makeOrg } from "../../test/factories";
import { scraperRepository } from "./scraper.repository";
import { scraperService } from "./scraper.service";

// Real-Postgres check of the AI field fallback inside importFromPage: a stored
// supplier spec, the real usage gate (checkAiAllowed) and usage recording, with
// ONLY the OpenAI client mocked. Written to the repo's integration conventions;
// run with `npm run test:integration` against the disposable test database.

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("../../utils/ai-model", () => ({
  CHAT_MODEL: "test-chat-model",
  UTILITY_MODEL: "test-utility-model",
  getOpenAI: () => ({ chat: { completions: { create } } }),
}));

const PAGE_TEXT = [
  "Hotel Sol Playa",
  "Your holiday",
  "Total price £1,200.00",
  "7 nights Half Board",
  "Departing 12 May 2028",
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
].join("\n");

const supplierKey = `it-fallback-${randomUUID().slice(0, 8)}`;
const host = `${supplierKey}.test`;
const createdIds: string[] = [];

async function makeSupplier(extraction: Record<string, unknown>) {
  const row = await scraperRepository.create({
    supplier_key: supplierKey,
    supplier_name: "Fallback Test Supplier",
    adapter_type: "dom",
    is_active: true,
    config: { adapterType: "dom", captureOnly: true, deepLink: { hostIncludes: host, pathIncludes: "" }, extraction },
  });
  createdIds.push(row.id);
  return row;
}

const field = (regex: string, transform?: string) => ({ from: "text", group: 1, regex, ...(transform ? { transform } : {}) });
const specWithBrokenPrice = {
  version: 1,
  fields: {
    accommodation: field("(Hotel Sol Playa)"),
    no_of_nights: field("(\\d+) nights", "number"),
    travel_date: field("Departing (\\d{1,2} \\w+ \\d{4})", "date"),
    sales_price: field("NOPE ([\\d,.]+)", "number"),
  },
};

beforeEach(async () => {
  create.mockReset();
  await truncateAll();
  for (const id of createdIds.splice(0)) await scraperRepository.remove(id);
});

afterAll(async () => {
  for (const id of createdIds.splice(0)) await scraperRepository.remove(id);
});

const importPage = (orgId: string) =>
  scraperService.importFromPage(
    { url: `https://www.${host}/deal/1`, title: "Deal", text: PAGE_TEXT, supplierKey },
    { orgId, branchId: null, userId: null, orgRoles: [] } as never,
  );

describe("scraperService.importFromPage AI field fallback (DB-backed, OpenAI mocked)", () => {
  it("fills a price the spec could not read, reports it, and meters the call as scraper_fields", async () => {
    const org = await makeOrg();
    await makeSupplier(specWithBrokenPrice);
    create.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ fields: { sales_price: { value: 1200, evidence: "Total price £1,200.00" } } }) } }],
      usage: { prompt_tokens: 400, completion_tokens: 30 },
    });

    const result = await importPage(org.id);

    expect(result.quote.sales_price).toBe(1200);
    expect(result.aiFilled).toContain("sales_price");
    expect(result.validation.issues.map((i) => i.code)).not.toContain("PRICE_ZERO");
    // Metering is fire-and-forget; give it a moment to land.
    await vi.waitFor(async () => {
      const rows = await db.select().from(aiUsageEvent).where(eq(aiUsageEvent.orgId, org.id));
      expect(rows.some((r) => r.feature === "scraper_fields")).toBe(true);
    });
  });

  it("ignores a value the page does not back", async () => {
    const org = await makeOrg();
    await makeSupplier(specWithBrokenPrice);
    create.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ fields: { sales_price: { value: 9999, evidence: "Total price £9,999.00" } } }) } }],
    });

    const result = await importPage(org.id);

    expect(result.quote.sales_price).toBe(0);
    expect(result.aiFilled).toEqual([]);
  });

  it("makes no AI call on a clean import", async () => {
    const org = await makeOrg();
    await makeSupplier({ ...specWithBrokenPrice, fields: { ...specWithBrokenPrice.fields, sales_price: field("Total price £([\\d,.]+)", "number") } });

    const result = await importPage(org.id);

    expect(result.quote.sales_price).toBe(1200);
    expect(result.aiFilled).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });
});
