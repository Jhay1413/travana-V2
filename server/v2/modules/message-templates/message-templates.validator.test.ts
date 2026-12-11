import { describe, it, expect } from "vitest";
import { createDraftValidator, liveDetailsValidator, liveIdValidator, listTemplatesValidator } from "./message-templates.validator";

describe("liveIdValidator", () => {
  it("accepts the delete with or without the optional channelId query", () => {
    expect(liveIdValidator.safeParse({ params: { templateId: "t1" }, query: {} }).success).toBe(true);
    expect(liveIdValidator.parse({ params: { templateId: "t1" }, query: { channelId: "c1" } }).query.channelId).toBe("c1");
    expect(liveIdValidator.safeParse({ params: { templateId: "t1" }, query: { channelId: "" } }).success).toBe(false);
  });
});

const base = { channelId: "c1", name: "hello_there", category: "UTILITY", header: null, body: "Hi {{1}} there", footer: null, buttonText: null, details: ["first_name"] };
const parse = (body: unknown) => createDraftValidator.safeParse({ body });

describe("createDraftValidator", () => {
  it("accepts a valid draft and turns blank optional text into null", () => {
    const r = createDraftValidator.parse({ body: { ...base, header: "  " } });
    expect(r.body.header).toBeNull();
  });
  it("refuses a bad name", () => {
    expect(parse({ ...base, name: "Hello There" }).success).toBe(false);
  });
  it("enforces every length limit", () => {
    expect(parse({ ...base, header: "x".repeat(61) }).success).toBe(false);
    expect(parse({ ...base, footer: "x".repeat(61) }).success).toBe(false);
    expect(parse({ ...base, buttonText: "x".repeat(26) }).success).toBe(false);
    expect(parse({ ...base, body: "x".repeat(1025) }).success).toBe(false);
    expect(parse({ ...base, body: "" }).success).toBe(false);
  });
  it("refuses days_to_go: nothing can fill it in", () => {
    expect(parse({ ...base, details: ["days_to_go"] }).success).toBe(false);
    expect(liveDetailsValidator.safeParse({ params: { templateId: "t1" }, body: { channelId: "c1", details: ["days_to_go"] } }).success).toBe(false);
  });
  it("refuses unknown details and the shop phone, and extra fields", () => {
    expect(parse({ ...base, details: ["nope"] }).success).toBe(false);
    expect(parse({ ...base, details: ["shop_phone"] }).success).toBe(false);
    expect(parse({ ...base, orgId: "x" }).success).toBe(false);
  });
});

describe("other validators", () => {
  it("list needs a channelId", () => {
    expect(listTemplatesValidator.safeParse({ query: {} }).success).toBe(false);
    expect(listTemplatesValidator.safeParse({ query: { channelId: "c1" } }).success).toBe(true);
  });
  it("live details need a channel and known details", () => {
    expect(liveDetailsValidator.safeParse({ params: { templateId: "t1" }, body: { channelId: "c1", details: ["first_name"] } }).success).toBe(true);
    expect(liveDetailsValidator.safeParse({ params: { templateId: "t1" }, body: { details: [] } }).success).toBe(false);
  });
});
