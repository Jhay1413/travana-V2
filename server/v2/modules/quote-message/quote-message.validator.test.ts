import { describe, it, expect } from "vitest";
import { quoteBodyProblem, renderQuoteMessageValidator, saveQuoteMessageValidator, testQuoteMessageValidator } from "./quote-message.validator";

const ok = { body: "Hi {{first_name}}, your quote: {{quote_link}}", signOffWithAgentName: false, linkDays: 7 };
const parse = (body: unknown) => saveQuoteMessageValidator.safeParse({ body });

describe("quoteBodyProblem", () => {
  it("accepts a message with the quote link and allowed details", () => {
    expect(quoteBodyProblem("Hi {{first_name}}, {{destination}} quote until {{quote_valid_until}}: {{quote_link}} call {{shop_phone}} {{agent_name}}")).toBeNull();
  });
  it("needs the quote link", () => {
    expect(quoteBodyProblem("Hi {{first_name}}")).toBe("The message must contain the quote link");
  });
  it("is 1 to 480 characters", () => {
    expect(quoteBodyProblem("   ")).toBe("Write the message");
    expect(quoteBodyProblem("{{quote_link}}" + "a".repeat(466))).toBeNull(); // exactly 480
    expect(quoteBodyProblem("{{quote_link}}" + "a".repeat(467))).toMatch(/up to 480/);
  });
  it("refuses characters a text message cannot carry", () => {
    expect(quoteBodyProblem("Your quote \u2013 {{quote_link}}")).toMatch(/character a text message cannot carry/);
    expect(quoteBodyProblem("Your quote \uD83D\uDE00 {{quote_link}}")).toMatch(/cannot carry/);
  });
  it("accepts GSM characters such as the pound sign", () => {
    expect(quoteBodyProblem("From \u00A3500 {{quote_link}}")).toBeNull();
  });
  it("refuses details this message does not offer", () => {
    expect(quoteBodyProblem("{{quote_link}} {{booking_reference}}")).toBe("{booking_reference} cannot be used in this message");
    expect(quoteBodyProblem("{{quote_link}} {{nonsense}}")).toMatch(/cannot be used/);
  });
});

describe("saveQuoteMessageValidator", () => {
  it("accepts a valid body", () => expect(parse(ok).success).toBe(true));
  it("rejects a recipient or any extra field", () => {
    expect(parse({ ...ok, to: "07123456789" }).success).toBe(false);
    expect(parse({ ...ok, orgId: "x" }).success).toBe(false);
  });
  it.each([0, 91, 7.5, -1])("rejects %s days with the plain message", (days) => {
    const r = parse({ ...ok, linkDays: days });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.errors[0]?.message).toBe("Enter a number of days from 1 to 90");
  });
  it("rejects days that are not a number", () => {
    const r = parse({ ...ok, linkDays: "7" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.errors[0]?.message).toBe("Enter a number of days from 1 to 90");
  });
  it.each([1, 7, 90])("accepts %s days", (days) => expect(parse({ ...ok, linkDays: days }).success).toBe(true));
});

describe("renderQuoteMessageValidator", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("needs both ids as uuids", () => {
    expect(renderQuoteMessageValidator.safeParse({ query: { quoteId: id, clientId: id } }).success).toBe(true);
    expect(renderQuoteMessageValidator.safeParse({ query: { quoteId: id } }).success).toBe(false);
    expect(renderQuoteMessageValidator.safeParse({ query: { quoteId: "x", clientId: id } }).success).toBe(false);
  });
});

describe("testQuoteMessageValidator", () => {
  it("takes no recipient", () => {
    expect(testQuoteMessageValidator.safeParse({ body: {} }).success).toBe(true);
    expect(testQuoteMessageValidator.safeParse({ body: undefined }).success).toBe(true);
    expect(testQuoteMessageValidator.safeParse({ body: { to: "07123456789" } }).success).toBe(false);
    expect(testQuoteMessageValidator.safeParse({ body: { phone: "1" } }).success).toBe(false);
  });
});
