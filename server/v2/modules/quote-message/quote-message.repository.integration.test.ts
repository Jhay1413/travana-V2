import { describe, it, expect, beforeEach } from "vitest";
import { quoteMessageRepository } from "./quote-message.repository";
import { quoteShareRepository } from "../quote-share/quote-share.repository";
import { quotePublicRepository } from "../quote/quote-public.repository";
import { truncateAll, makeOrg, makeUser, makeTransaction, makeQuote } from "../../test/factories";

// WRITTEN, NOT RUN: needs the test database (npm run db:test:up && db:test:push, then npm run test:integration).

let orgId: string;
let otherOrgId: string;
let agentId: string;

beforeEach(async () => {
  await truncateAll();
  orgId = (await makeOrg({ name: "Tinas Travel" })).id;
  otherOrgId = (await makeOrg({ name: "Other Travel" })).id;
  agentId = (await makeUser()).id;
});

describe("quoteMessageRepository settings", () => {
  it("has no row until one is saved, then keeps one row per agency", async () => {
    expect(await quoteMessageRepository.findByOrg(orgId)).toBeNull();
    await quoteMessageRepository.upsert(orgId, { body: null, signOffAgent: true, linkDays: 10 }, agentId);
    await quoteMessageRepository.upsert(orgId, { body: "Hi {{first_name}} {{quote_link}}", signOffAgent: false, linkDays: 3 }, agentId);
    expect(await quoteMessageRepository.findByOrg(orgId)).toEqual({ body: "Hi {{first_name}} {{quote_link}}", signOffAgent: false, linkDays: 3 });
  });

  it("never shows one agency's settings to another", async () => {
    await quoteMessageRepository.upsert(orgId, { body: null, signOffAgent: true, linkDays: 10 }, agentId);
    expect(await quoteMessageRepository.findByOrg(otherOrgId)).toBeNull();
  });
});

describe("marking a quote sent", () => {
  async function quoteOfOrg() {
    const txn = await makeTransaction({ user_id: agentId, org_id: orgId });
    return makeQuote({ transaction_id: txn.id, quote_token: `TOK${Math.random().toString(36).slice(2, 12)}` });
  }

  it("leaves the link without an end date while the agency has no settings", async () => {
    const q = await quoteOfOrg();
    await quoteShareRepository.updateSentInfo(q.id, "sms");
    expect(await quotePublicRepository.findLinkValidUntil(q.id)).toBeNull();
  });

  it("ends the link linkDays after the send once the agency has settings", async () => {
    await quoteMessageRepository.upsert(orgId, { body: null, signOffAgent: false, linkDays: 7 }, agentId);
    const q = await quoteOfOrg();
    const before = Date.now();
    await quoteShareRepository.updateSentInfo(q.id, "sms");
    const until = await quotePublicRepository.findLinkValidUntil(q.id);
    expect(until).not.toBeNull();
    const days = ((until as Date).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThan(7.01);
  });

  it("keeps a never-ending link when a quote first sent before the settings existed is sent again", async () => {
    const q = await quoteOfOrg();
    await quoteShareRepository.updateSentInfo(q.id, "sms");
    await quoteMessageRepository.upsert(orgId, { body: null, signOffAgent: false, linkDays: 7 }, agentId);
    await quoteShareRepository.updateSentInfo(q.id, "whatsapp");
    expect(await quotePublicRepository.findLinkValidUntil(q.id)).toBeNull();
  });

  it("renews the end date when a quote that already has one is sent again", async () => {
    await quoteMessageRepository.upsert(orgId, { body: null, signOffAgent: false, linkDays: 7 }, agentId);
    const q = await quoteOfOrg();
    await quoteShareRepository.updateSentInfo(q.id, "sms");
    await quoteMessageRepository.upsert(orgId, { body: null, signOffAgent: false, linkDays: 30 }, agentId);
    await quoteShareRepository.updateSentInfo(q.id, "sms");
    const days = (((await quotePublicRepository.findLinkValidUntil(q.id)) as Date).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
  });
});
