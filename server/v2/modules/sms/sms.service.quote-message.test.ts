import { describe, it, expect, vi } from "vitest";

vi.mock("./sms.repository", () => ({ smsRepository: {} }));
vi.mock("../customer-messaging/customer-messaging.seeds", () => ({ withAgencySignature: (b: string) => b }));
vi.mock("../platform-admin/platform-admin-credits.repository", () => ({
  platformAdminCreditsRepository: {},
  startOfMonthUtc: () => new Date(0),
}));

import { buildPublicQuoteMessage, PUBLIC_QUOTE_MESSAGE_BODY } from "./sms.service";

const base = { firstName: "Ann", token: "tok", companyName: "Tinas Travel" };
const URL_TAIL = /\/view-quote\/tok/;

describe("buildPublicQuoteMessage", () => {
  it("is exactly the built-in message with no body or sign-off (as before)", () => {
    const { text, quoteUrl } = buildPublicQuoteMessage(base);
    expect(quoteUrl).toMatch(URL_TAIL);
    expect(text).toBe(`Hi Ann, your quote is ready - tap to view it: ${quoteUrl} - Tinas Travel`);
    expect(PUBLIC_QUOTE_MESSAGE_BODY).toContain("{{quote_url}}{{signature}}");
  });

  it("has no ending when the agency name is unknown", () => {
    expect(buildPublicQuoteMessage({ firstName: "Ann", token: "tok" }).text).toMatch(/view-quote\/tok$/);
  });

  it("puts the agent's name before the agency name", () => {
    const { text, quoteUrl } = buildPublicQuoteMessage({ ...base, signOffName: "James" });
    expect(text).toBe(`Hi Ann, your quote is ready - tap to view it: ${quoteUrl} - James, Tinas Travel`);
  });

  it("signs off with the agent alone when the agency name is unknown", () => {
    expect(buildPublicQuoteMessage({ firstName: "Ann", token: "tok", signOffName: "James" }).text).toMatch(/ - James$/);
  });

  it("ignores a blank sign-off name", () => {
    expect(buildPublicQuoteMessage({ ...base, signOffName: "  " }).text).toMatch(/ - Tinas Travel$/);
  });

  it("uses a custom body, fills its details and still adds the ending", () => {
    const { text, quoteUrl } = buildPublicQuoteMessage({
      ...base,
      signOffName: "James",
      body: "Hi {{first_name}}, your {{destination}} quote is open until {{quote_valid_until}}: {{quote_link}} Call {{shop_phone}}",
      details: { destination: "Tenerife", validUntil: "21 December 2026", shopPhone: "0191 594 7999" },
    });
    expect(text).toBe(`Hi Ann, your Tenerife quote is open until 21 December 2026: ${quoteUrl} Call 0191 594 7999 - James, Tinas Travel`);
  });

  it("fills {{agent_name}} from the sign-off name or the details", () => {
    expect(buildPublicQuoteMessage({ ...base, signOffName: "James", body: "From {{agent_name}} {{quote_link}}" }).text).toMatch(/^From James /);
    expect(buildPublicQuoteMessage({ ...base, body: "From {{agent_name}} {{quote_link}}", details: { agentName: "Sam" } }).text).toMatch(/^From Sam /);
  });

  it("treats an empty custom body as the built-in message", () => {
    expect(buildPublicQuoteMessage({ ...base, body: "  " }).text).toBe(buildPublicQuoteMessage(base).text);
    expect(buildPublicQuoteMessage({ ...base, body: null }).text).toBe(buildPublicQuoteMessage(base).text);
  });

  it("produces GSM-safe text for the built-in message", () => {
    expect(buildPublicQuoteMessage({ ...base, signOffName: "James" }).text).toMatch(/^[\x20-\x7E]+$/);
  });
});
